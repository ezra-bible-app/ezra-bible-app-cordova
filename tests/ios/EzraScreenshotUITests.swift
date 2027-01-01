/* This file is part of Ezra Bible App.

   Copyright (C) 2019 - 2026 Ezra Bible App Development Team <contact@ezrabibleapp.net>

   Ezra Bible App is free software: you can redistribute it and/or modify
   it under the terms of the GNU General Public License as published by
   the Free Software Foundation, either version 2 of the License, or
   (at your option) any later version.

   Ezra Bible App is distributed in the hope that it will be useful,
   but WITHOUT ANY WARRANTY; without even the implied warranty of
   MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
   GNU General Public License for more details.

   You should have received a copy of the GNU General Public License
   along with Ezra Bible App. See the file LICENSE.
   If not, see <http://www.gnu.org/licenses/>. */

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
        let selectedVerse: String?
        let orientation: String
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
        let orientation: UIDeviceOrientation = parameters.orientation == "landscape" ? .landscapeLeft : .portrait
        XCUIDevice.shared.orientation = orientation
        app.launchArguments += [
            "-AppleLanguages", "(en)", "-AppleLocale", "en_US",
            "--ezra-screenshot-orientation=\(parameters.orientation)"
        ]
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
        let start = webView.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.65))
        start.press(
            forDuration: 0.1,
            thenDragTo: webView.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.45)),
            withVelocity: .slow, thenHoldForDuration: 0.1
        )
        // Short chapters cannot scroll, so also select the first verse.
        firstVerse.coordinate(withNormalizedOffset: CGVector(dx: 1, dy: 0.5))
            .withOffset(CGVector(dx: 60, dy: 0)).tap()
    }

    func testCapture() {
        guard let webView = launch(), waitForChapter(in: webView) != nil else { return }
        let webViewFrame = webView.frame

        for verse in parameters.verses where !verse.tags.isEmpty {
            let reference = webView.staticTexts[verse.label].firstMatch
            guard reference.waitForExistence(timeout: 60) else {
                XCTFail("Verse \(verse.label) was not found")
                return
            }
            let top = reference.frame.minY
            let next = verse.nextLabel.map { webView.staticTexts[$0].firstMatch }
            let bottom = next.map { $0.frame.minY } ?? webViewFrame.maxY
            for tag in verse.tags {
                let candidates = webView.staticTexts.matching(identifier: tag)
                guard candidates.firstMatch.waitForExistence(timeout: 60),
                      candidates.allElementsBoundByIndex.contains(where: { candidate in
                          let center = candidate.frame.midY
                          return center >= top && center < bottom && candidate.isHittable
                      }) else {
                    XCTFail("Tag \(tag) was not visible on verse \(verse.label)")
                    return
                }
            }
        }

        if parameters.tagPanel {
            let tagPanel = webView.otherElements["complementary"].firstMatch
            if !tagPanel.exists {
                let tagPanelButton = webView.buttons["\u{f02c}"].firstMatch
                guard tagPanelButton.waitForExistence(timeout: 30), tagPanelButton.isHittable else {
                    XCTFail("Tag panel control was not accessible")
                    return
                }
                tagPanelButton.tap()
            }
            guard tagPanel.waitForExistence(timeout: 30) else {
                XCTFail("Tag panel did not open")
                return
            }
        }

        let image = XCUIScreen.main.screenshot().image
        let format = UIGraphicsImageRendererFormat()
        format.scale = image.scale
        let data = UIGraphicsImageRenderer(size: image.size, format: format).pngData { _ in
            image.draw(in: CGRect(origin: .zero, size: image.size))
        }
        let screenshot = XCTAttachment(data: data, uniformTypeIdentifier: "public.png")
        screenshot.name = "Ezra app screen"
        screenshot.lifetime = .keepAlways
        add(screenshot)
    }

}