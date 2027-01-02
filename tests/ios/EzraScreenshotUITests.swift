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
        struct Note: Decodable {
            let label: String
            let nextLabel: String?
            let text: String
        }
        let module: String
        let language: String
        let repository: String
        let chapter: Int
        let verses: [Verse]
        let notes: [Note]?
        let scrollTo: String?
        let selectedVerse: String?
        let orientation: String
        let tagPanel: Bool
        let listTag: String?
        let expectedReferences: [String]?
        let unassignedReference: String?
        let searchTerm: String?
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

        for note in parameters.notes ?? [] {
            let reference = webView.staticTexts[note.label].firstMatch
            guard reference.waitForExistence(timeout: 60) else {
                XCTFail("Verse \(note.label) for note was not found")
                return
            }
            let noteText = webView.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", note.text)).firstMatch
            guard noteText.waitForExistence(timeout: 60), noteText.isHittable else {
                XCTFail("Note on verse \(note.label) was not visible")
                return
            }
            let next = note.nextLabel.map { webView.staticTexts[$0].firstMatch }
            let bottom = next.flatMap { $0.exists ? $0.frame.minY : nil } ?? webViewFrame.maxY
            guard noteText.frame.midY >= reference.frame.minY && noteText.frame.midY < bottom else {
                XCTFail("Note text was not displayed with verse \(note.label)")
                return
            }
        }

        let tagPanel = webView.otherElements["complementary"].firstMatch
        if parameters.tagPanel {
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
        } else if tagPanel.exists {
            let tagPanelButton = webView.buttons["\u{f02c}"].firstMatch
            guard tagPanelButton.waitForExistence(timeout: 30), tagPanelButton.isHittable else {
                XCTFail("Tag panel control was not accessible")
                return
            }
            tagPanelButton.tap()
            let closed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == NO"), object: tagPanel)
            guard XCTWaiter.wait(for: [closed], timeout: 30) == .completed else {
                XCTFail("Tag panel did not close")
                return
            }
        }

        attachScreenshot()
    }

    func testInstallationAssistant() {
        guard let webView = launch() else { return }
        let addTranslations = webView.buttons["Add Bible translations"].firstMatch
        guard addTranslations.waitForExistence(timeout: 300), addTranslations.isHittable else {
            XCTFail("Add Bible translations button was not accessible")
            return
        }
        addTranslations.tap()
        let prompt = webView.staticTexts.matching(
            NSPredicate(format: "label CONTAINS[c] %@", "Please choose at least one of the following languages")
        ).firstMatch
        let language = webView.switches.matching(
            NSPredicate(format: "label BEGINSWITH[c] %@", parameters.language)
        ).firstMatch
        guard prompt.waitForExistence(timeout: 300), language.waitForExistence(timeout: 300) else {
            XCTFail("Language selection or the requested language was not accessible after the catalog update")
            return
        }
        let ready = XCTNSPredicateExpectation(predicate: NSPredicate(format: "hittable == YES"), object: language)
        _ = XCTWaiter.wait(for: [ready], timeout: 30)
        for _ in 0..<12 {
            if language.isHittable { break }
            webView.swipeUp()
        }
        guard prompt.exists, language.isHittable else {
            XCTFail("Language selection was not ready for interaction")
            return
        }
        attachScreenshot()
    }

    func testTaggedVerses() {
        guard let tag = parameters.listTag, let references = parameters.expectedReferences, !references.isEmpty,
              let unassigned = parameters.unassignedReference else {
            XCTFail("Tagged-verses parameters are incomplete")
            return
        }
        guard let webView = launch(), waitForChapter(in: webView) != nil else { return }
        let oldReference = webView.staticTexts[unassigned].firstMatch
        guard oldReference.waitForExistence(timeout: 60) else {
            XCTFail("Cannot verify navigation: chapter verse \(unassigned) was not accessible before selection")
            return
        }
        let namedMenu = webView.descendants(matching: .any).matching(identifier: "Tags").firstMatch
        let menu = namedMenu.exists && namedMenu.isHittable ? namedMenu : webView.staticTexts["\u{f02c}"].firstMatch
        guard menu.waitForExistence(timeout: 60), menu.isHittable else {
            XCTFail("Tags selection menu was not accessible")
            return
        }
        menu.tap()
        let tagTitle = webView.staticTexts[tag].firstMatch
        guard tagTitle.waitForExistence(timeout: 60), tagTitle.isHittable else {
            XCTFail("Tag \(tag) was not accessible in the selection menu")
            return
        }
        tagTitle.tap()
        let selected = webView.staticTexts["1 tag selected"].firstMatch
        let confirm = webView.buttons["Show tagged verses"].firstMatch
        guard selected.waitForExistence(timeout: 30), confirm.waitForExistence(timeout: 30), confirm.isHittable else {
            XCTFail("The requested tag could not be selected in the tag menu")
            return
        }
        confirm.tap()
        let heading = webView.staticTexts.matching(
            NSPredicate(format: "label CONTAINS[c] %@", "Verses tagged with")
        ).firstMatch
        let replaced = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == NO"), object: oldReference)
        guard heading.waitForExistence(timeout: 120),
              XCTWaiter.wait(for: [replaced], timeout: 120) == .completed else {
            XCTFail("The tagged list did not replace the original chapter")
            return
        }
        let tagTexts = webView.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", tag))
        guard heading.label.contains(tag) || tagTexts.allElementsBoundByIndex.contains(where: {
            $0.isHittable && abs($0.frame.midY - heading.frame.midY) < 60
        }) else {
            XCTFail("The tagged list did not identify \(tag)")
            return
        }
        for reference in references {
            let verse = webView.staticTexts[reference].firstMatch
            guard verse.waitForExistence(timeout: 60), verse.isHittable else {
                XCTFail("Tagged verse \(reference) was not visible in the list")
                return
            }
        }
        attachScreenshot()
    }

    func testSearchChart() {
        guard let term = parameters.searchTerm, !term.isEmpty else {
            XCTFail("Search term is missing")
            return
        }
        guard let webView = launch(), waitForChapter(in: webView) != nil else { return }
        let namedMenu = webView.descendants(matching: .any).matching(identifier: "Search").firstMatch
        let menu = namedMenu.exists && namedMenu.isHittable ? namedMenu : webView.staticTexts["\u{f002}"].firstMatch
        guard menu.waitForExistence(timeout: 60), menu.isHittable else {
            XCTFail("Search menu was not accessible")
            return
        }
        menu.tap()
        let field = webView.textFields.firstMatch
        guard field.waitForExistence(timeout: 30), field.isHittable else {
            XCTFail("Search input was not accessible")
            return
        }
        field.tap()
        field.typeText(term)
        let scope = webView.descendants(matching: .any).matching(
            NSPredicate(format: "label == %@ OR value == %@", "Current book", "Current book")
        ).firstMatch
        guard scope.waitForExistence(timeout: 30), scope.isHittable else {
            XCTFail("Search scope control was not accessible; whole-Bible search cannot be verified")
            return
        }
        scope.tap()
        let wheel = app.pickerWheels.firstMatch
        let wholeBible = app.descendants(matching: .any).matching(identifier: "Whole Bible").firstMatch
        if wholeBible.waitForExistence(timeout: 5), wholeBible.isHittable {
            wholeBible.tap()
        } else if wheel.waitForExistence(timeout: 10) {
            wheel.adjust(toPickerWheelValue: "Whole Bible")
            guard (wheel.value as? String) == "Whole Bible" else {
                XCTFail("Whole Bible search scope was not selected")
                return
            }
            let done = app.buttons["Done"].firstMatch
            if done.exists && done.isHittable { done.tap() }
        } else {
            XCTFail("Search scope picker was not accessible; whole-Bible search cannot be verified")
            return
        }
        let selectedScope = webView.descendants(matching: .any).matching(
            NSPredicate(format: "label == %@ OR value == %@", "Whole Bible", "Whole Bible")
        ).firstMatch
        guard selectedScope.waitForExistence(timeout: 15) else {
            XCTFail("Whole Bible search scope did not remain selected")
            return
        }
        let popupMode = webView.descendants(matching: .any).matching(
            NSPredicate(format: "label == %@ OR value == %@", "Open in popup", "Open in popup")
        ).firstMatch
        if popupMode.exists && popupMode.isHittable {
            popupMode.tap()
            let currentTab = app.descendants(matching: .any).matching(identifier: "Open in current tab").firstMatch
            guard currentTab.waitForExistence(timeout: 15), currentTab.isHittable else {
                XCTFail("Current-tab search display mode was not accessible")
                return
            }
            currentTab.tap()
        }
        let currentMode = webView.descendants(matching: .any).matching(
            NSPredicate(format: "label == %@ OR value == %@", "Open in current tab", "Open in current tab")
        ).firstMatch
        guard currentMode.waitForExistence(timeout: 15) else {
            XCTFail("Current-tab search display mode was not selected")
            return
        }
        let search = webView.buttons["Search"].firstMatch
        guard search.waitForExistence(timeout: 30), search.isHittable else {
            XCTFail("Start search control was not accessible")
            return
        }
        search.tap()
        let result = webView.staticTexts.matching(
            NSPredicate(format: "label CONTAINS[c] %@", "Search results for")
        ).firstMatch
        guard result.waitForExistence(timeout: 300) else {
            XCTFail("Whole-Bible search did not report results for \(term)")
            return
        }
        let resultTerm = webView.staticTexts.matching(NSPredicate(format: "label CONTAINS[c] %@", term)).firstMatch
        guard result.label.localizedCaseInsensitiveContains(term) || resultTerm.waitForExistence(timeout: 30) else {
            XCTFail("Search results did not identify \(term)")
            return
        }
        let chart = webView.images.matching(
            NSPredicate(format: "label BEGINSWITH %@", "Verse statistics chart: ")
        ).firstMatch
        guard chart.waitForExistence(timeout: 120), chart.isHittable,
              let count = Int(chart.label.replacingOccurrences(of: "Verse statistics chart: ", with: "")),
              count >= 2 else {
            XCTFail("A visible chart with results from at least two books was not rendered")
            return
        }
        var image: UIImage?
        let visibleChart = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
            image = self.screenshotWithVisibleChart(chart)
            return image != nil
        }, object: nil)
        guard XCTWaiter.wait(for: [visibleChart], timeout: 30) == .completed, let screenshot = image else {
            XCTFail("The captured screen did not show the chart bars")
            return
        }
        attachScreenshot(screenshot)
    }

    private func screenshotWithVisibleChart(_ chart: XCUIElement) -> UIImage? {
        let image = XCUIScreen.main.screenshot().image
        let format = UIGraphicsImageRendererFormat()
        format.scale = image.scale
        let normalized = UIGraphicsImageRenderer(size: image.size, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: image.size))
        }
        guard let screen = normalized.cgImage else { return nil }
        let frame = chart.frame
        let pixels = CGRect(x: frame.minX * normalized.scale, y: frame.minY * normalized.scale,
                            width: frame.width * normalized.scale, height: frame.height * normalized.scale).integral
        guard pixels.width > 0, pixels.height > 0,
              CGRect(x: 0, y: 0, width: screen.width, height: screen.height).contains(pixels),
              let crop = screen.cropping(to: pixels) else { return nil }
        let width = crop.width
        let height = crop.height
        var buffer = [UInt8](repeating: 0, count: width * height * 4)
        let count = buffer.withUnsafeMutableBytes { bytes -> Int in
            guard let context = CGContext(data: bytes.baseAddress, width: width, height: height,
                                          bitsPerComponent: 8, bytesPerRow: width * 4,
                                          space: CGColorSpaceCreateDeviceRGB(),
                                          bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue |
                                            CGBitmapInfo.byteOrder32Big.rawValue) else { return 0 }
            context.draw(crop, in: CGRect(x: 0, y: 0, width: width, height: height))
            var matches = 0
            for index in stride(from: 0, to: bytes.count, by: 4) {
                let red = Int(bytes[index])
                let green = Int(bytes[index + 1])
                let blue = Int(bytes[index + 2])
                if red < 130 && green > 100 && blue > 150 && blue > red + 40 { matches += 1 }
            }
            return matches
        }
        return count >= 30 ? normalized : nil
    }

    private func attachScreenshot(_ captured: UIImage? = nil) {
        let image = captured ?? XCUIScreen.main.screenshot().image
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