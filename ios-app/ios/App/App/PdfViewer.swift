import UIKit
import Capacitor
import PDFKit

// THE PHONE'S PDF VIEWER (2026-12-14, Michael).
//
// In the web view a PDF drew at its full page width (8.5 inches, about twice an iPhone's width), so on
// the Files page he had to drag the page around to read it. This shows the PDF in Apple's own PDF view
// instead: full screen, each page fitted to the screen's width, scrolling up and down only (pinch to
// zoom still works). It turns sideways with the phone. The rotate button turns it even when Portrait
// Orientation Lock is on, and closing the viewer puts the app back upright if the button turned it.
//
// app.js calls it as window.Capacitor.Plugins.PdfViewer.show(...) and falls back to the old in-page
// viewer when this plugin is missing. Registered in BloomBridgeViewController (WidgetBridge.swift).

@objc(PdfViewerPlugin)
public class PdfViewerPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PdfViewerPlugin"
    public let jsName = "PdfViewer"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "show", returnType: CAPPluginReturnPromise),
    ]

    // { title, url }: a file the app can download (the Files page's signed links).
    // { title, base64 }: a PDF the web page built itself (the agreement preview is a blob: link,
    // which native code cannot read).
    @objc func show(_ call: CAPPluginCall) {
        let title = call.getString("title") ?? "PDF"
        if let b64 = call.getString("base64"), !b64.isEmpty {
            guard let data = Data(base64Encoded: b64) else { call.reject("The PDF data could not be read."); return }
            present(data: data, title: title, call: call)
            return
        }
        guard let link = call.getString("url"), let url = URL(string: link), url.scheme == "https" else {
            call.reject("A PDF link or the PDF itself is required.")
            return
        }
        URLSession.shared.dataTask(with: url) { data, response, error in
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            guard let data = data, error == nil, status == 200 else {
                call.reject(error?.localizedDescription ?? "Could not download the PDF (status \(status)).")
                return
            }
            self.present(data: data, title: title, call: call)
        }.resume()
    }

    private func present(data: Data, title: String, call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let doc = PDFDocument(data: data) else { call.reject("That file is not a readable PDF."); return }
            guard var host = self.bridge?.viewController else { call.reject("There is no screen to show the PDF on."); return }
            while let top = host.presentedViewController { host = top }
            let nav = PdfNavController(rootViewController: PdfViewerController(document: doc, data: data, title: title))
            nav.modalPresentationStyle = .fullScreen
            host.present(nav, animated: true) { call.resolve() }
        }
    }
}

// Decides which ways the viewer may face. nil = follow the phone. Set only by the rotate button.
final class PdfNavController: UINavigationController {
    var lock: UIInterfaceOrientationMask?
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { lock ?? .allButUpsideDown }
    override var shouldAutorotate: Bool { true }
}

final class PdfViewerController: UIViewController {
    private let pdfView = PDFView()
    private let document: PDFDocument
    private let data: Data
    private let docTitle: String
    private var fittedWidth: CGFloat = 0

    init(document: PDFDocument, data: Data, title: String) {
        self.document = document
        self.data = data
        self.docTitle = title
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    override func viewDidLoad() {
        super.viewDidLoad()
        title = docTitle
        view.backgroundColor = .systemGray5

        pdfView.translatesAutoresizingMaskIntoConstraints = false
        pdfView.backgroundColor = .systemGray5
        pdfView.displayMode = .singlePageContinuous
        pdfView.displayDirection = .vertical
        pdfView.displaysPageBreaks = true
        pdfView.document = document
        pdfView.autoScales = true
        view.addSubview(pdfView)
        // Inside the safe area at the sides, so sideways the notch never covers the page.
        NSLayoutConstraint.activate([
            pdfView.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            pdfView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            pdfView.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor),
            pdfView.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor),
        ])

        navigationItem.leftBarButtonItem = UIBarButtonItem(barButtonSystemItem: .done, target: self, action: #selector(close))
        let share = UIBarButtonItem(barButtonSystemItem: .action, target: self, action: #selector(shareFile))
        share.accessibilityLabel = "Share or save"
        var right = [share]
        if #available(iOS 16.0, *) {
            let turn = UIBarButtonItem(image: UIImage(systemName: "rotate.right"), style: .plain, target: self, action: #selector(turn))
            turn.accessibilityLabel = "Turn sideways or upright"
            right.append(turn)
        }
        navigationItem.rightBarButtonItems = right
    }

    // Re-fit to the width whenever the width changes (opening, and every turn of the phone). The
    // smallest zoom is the fitted width, so the page can never sit narrower than the screen.
    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        let width = pdfView.bounds.width
        guard width > 0, abs(width - fittedWidth) > 0.5 else { return }
        fittedWidth = width
        let fit = pdfView.scaleFactorForSizeToFit
        guard fit > 0 else { return }
        pdfView.minScaleFactor = fit
        pdfView.maxScaleFactor = fit * 4
        pdfView.scaleFactor = fit
        pdfView.autoScales = true
    }

    @available(iOS 16.0, *)
    @objc private func turn() {
        guard let nav = navigationController as? PdfNavController, let scene = view.window?.windowScene else { return }
        let goSideways = !scene.interfaceOrientation.isLandscape
        nav.lock = goSideways ? .landscape : .portrait
        nav.setNeedsUpdateOfSupportedInterfaceOrientations()
        scene.requestGeometryUpdate(.iOS(interfaceOrientations: goSideways ? .landscapeRight : .portrait)) { _ in }
        // Back upright, hand the choice back to the phone.
        if !goSideways {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) {
                nav.lock = nil
                nav.setNeedsUpdateOfSupportedInterfaceOrientations()
            }
        }
    }

    @objc private func close() {
        // The rotate button turned it sideways: stand the app back up on the way out, or with
        // Portrait Orientation Lock on the whole CRM would stay sideways.
        if #available(iOS 16.0, *), let nav = navigationController as? PdfNavController, nav.lock == .landscape,
           let scene = view.window?.windowScene {
            nav.lock = .portrait
            nav.setNeedsUpdateOfSupportedInterfaceOrientations()
            scene.requestGeometryUpdate(.iOS(interfaceOrientations: .portrait)) { _ in }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { self.dismiss(animated: true) }
            return
        }
        dismiss(animated: true)
    }

    @objc private func shareFile() {
        var name = docTitle.replacingOccurrences(of: "/", with: "-")
        if !name.lowercased().hasSuffix(".pdf") { name += ".pdf" }
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(name)
        do { try data.write(to: file, options: .atomic) } catch { return }
        let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        sheet.popoverPresentationController?.barButtonItem = navigationItem.rightBarButtonItems?.first
        present(sheet, animated: true)
    }
}
