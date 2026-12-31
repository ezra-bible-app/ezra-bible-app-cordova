import Foundation
import UIKit
import XCTest

// Driven by scripts/ios/screenshot.js, which seeds the app data between the tests.
final class EzraScreenshotUITests: XCTestCase {
    private let app = XCUIApplication()
    private var parameters: Parameters!

    private struct Parameters: Decodable {
        struct Verse: Decodable {
            let label: String
            let nextLabel: String?
            let tags: [String]
        }
        let module: String
        let language: String
        let repository: String
        let chapter: Int
        let verses: [Verse]
        let scrollTo: String?
        let tagPanel: Bool
    }

    override func setUpWithError() throws {
        try super.setUpWithError()
        let json = ProcessInfo.processInfo.environment["EZRA_SCREENSHOT"]
        try XCTSkipIf(json == nil, "Screenshot parameters are not set")
        parameters = try JSONDecoder().decode(Parameters.self, from: Data(json!.utf8))
    }

    override func tearDownWithError() throws {
        if (testRun?.totalFailureCount ?? 0) > 0 {
            let screenshot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            screenshot.name = "Ezra failure screen"
            screenshot.lifetime = .keepAlways
            add(screenshot)
            let hierarchy = XCTAttachment(string: app.debugDescription)
            hierarchy.name = "Ezra accessibility hierarchy"
            hierarchy.lifetime = .keepAlways
            add(hierarchy)
        }
        try super.tearDownWithError()
    }

    private func launch() -> XCUIElement? {
        app.launchArguments += ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        let webView = app.webViews.firstMatch
        guard webView.waitForExistence(timeout: 45) else {
            XCTFail("Cordova WKWebView did not appear")
            return nil
        }
        return webView
    }

    private func waitForChapter(in webView: XCUIElement) -> XCUIElement? {
        let firstVerse = webView.staticTexts.matching(
            NSPredicate(format: "label MATCHES %@", "\(parameters.chapter)[^0-9]1")
        ).firstMatch
        guard firstVerse.waitForExistence(timeout: 300) else {
            XCTFail("Chapter \(parameters.chapter) did not appear")
            return nil
        }
        return firstVerse
    }

    func testInstallModule() {
        guard let webView = launch() else { return }
        let addTranslations = webView.buttons["Add Bible translations"].firstMatch
        guard addTranslations.waitForExistence(timeout: 300), addTranslations.isHittable else {
            XCTFail("Add Bible translations button was not accessible")
            return
        }
        addTranslations.tap()
        guard installModule(
            parameters.module, language: parameters.language, repository: parameters.repository, in: webView
        ) else { return }
    }

    // The app caches the rendered chapter once it is scrolled or a verse is selected.
    func testRenderPassage() {
        guard let webView = launch(), let firstVerse = waitForChapter(in: webView) else { return }
        Thread.sleep(forTimeInterval: 5)
        let start = webView.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.65))
        start.press(
            forDuration: 0.1,
            thenDragTo: webView.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.45)),
            withVelocity: .slow, thenHoldForDuration: 0.1
        )
        Thread.sleep(forTimeInterval: 2)
        // Short chapters cannot scroll, so also select the first verse.
        firstVerse.coordinate(withNormalizedOffset: CGVector(dx: 1, dy: 0.5))
            .withOffset(CGVector(dx: 60, dy: 0)).tap()
        Thread.sleep(forTimeInterval: 5)
    }

    func testCapture() {
        guard let webView = launch(), waitForChapter(in: webView) != nil else { return }
        Thread.sleep(forTimeInterval: 5)

        for verse in parameters.verses where !verse.tags.isEmpty {
            let reference = webView.staticTexts[verse.label].firstMatch
            guard reference.waitForExistence(timeout: 60) else {
                XCTFail("Verse \(verse.label) was not found")
                return
            }
            scroll(to: reference, in: webView, drag: 0.30...0.70)
            let top = reference.frame.minY
            let next = verse.nextLabel.map { webView.staticTexts[$0].firstMatch }
            let bottom = next.map { $0.frame.minY } ?? webView.frame.maxY
            for tag in verse.tags {
                let candidates = webView.staticTexts.matching(identifier: tag).allElementsBoundByIndex
                guard candidates.contains(where: { $0.frame.midY >= top && $0.frame.midY < bottom }) else {
                    XCTFail("Tag \(tag) was not visible on verse \(verse.label)")
                    return
                }
            }
        }

        if parameters.tagPanel {
            let tagPanelButton = webView.buttons["\u{f02c}"].firstMatch
            guard tagPanelButton.waitForExistence(timeout: 30), tagPanelButton.isHittable else {
                XCTFail("Tag panel control was not accessible")
                return
            }
            tagPanelButton.tap()
            guard webView.otherElements["complementary"].firstMatch.waitForExistence(timeout: 30) else {
                XCTFail("Tag panel did not open")
                return
            }
            Thread.sleep(forTimeInterval: 3)
        }

        if let label = parameters.scrollTo {
            let reference = webView.staticTexts[label].firstMatch
            guard reference.waitForExistence(timeout: 60) else {
                XCTFail("Verse \(label) was not found")
                return
            }
            scroll(to: reference, in: webView, drag: parameters.tagPanel ? 0.20...0.40 : 0.30...0.70)
        }

        Thread.sleep(forTimeInterval: 2)
        let screenshot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        screenshot.name = "Ezra app screen"
        screenshot.lifetime = .keepAlways
        add(screenshot)
    }

    // Stops early at the end of the chapter, where the position no longer changes.
    private func scroll(to reference: XCUIElement, in webView: XCUIElement, drag: ClosedRange<CGFloat>) {
        var previous = CGFloat.greatestFiniteMagnitude
        for _ in 0..<80 {
            let position = reference.frame.midY
            if abs(position - previous) < 1 { break }
            previous = position
            let band: ClosedRange<CGFloat>
            if UIDevice.current.userInterfaceIdiom == .pad {
                band = parameters.tagPanel ? 0.12...0.16 : 0.10...0.14
            } else {
                band = parameters.tagPanel ? 0.12...0.30 : 0.15...0.35
            }
            if band.contains((position - webView.frame.minY) / webView.frame.height) { break }
            scrollIntoBand(reference, in: webView, band: band, drag: drag, attempts: 1)
        }
    }
}
