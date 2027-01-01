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
import XCTest

extension XCTestCase {
    /// Drags until the element's vertical center is within the band, given as fractions of the web view height.
    func scrollIntoBand(
        _ element: XCUIElement, in webView: XCUIElement, band: ClosedRange<CGFloat>,
        drag: ClosedRange<CGFloat> = 0.40...0.65, attempts: Int = 8
    ) {
        let webViewFrame = webView.frame
        for _ in 0..<attempts {
            let position = (element.frame.midY - webViewFrame.minY) / webViewFrame.height
            if band.contains(position) { break }
            let startY = position < band.lowerBound ? drag.lowerBound : drag.upperBound
            let endY = position < band.lowerBound ? drag.upperBound : drag.lowerBound
            webView.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: startY)).press(
                forDuration: 0.1,
                thenDragTo: webView.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: endY)),
                withVelocity: .slow, thenHoldForDuration: 0.1
            )
        }
    }

    /// Expects the module assistant's language page to be opening.
    func installModule(
        _ moduleCode: String, language: String, repository: String = "CrossWire", in webView: XCUIElement
    ) -> Bool {
        let languagePrompt = webView.staticTexts.matching(
            NSPredicate(format: "label CONTAINS[c] %@", "Please choose at least one of the following languages")
        ).firstMatch
        // On a fresh Simulator the app may still be initializing its backend.
        guard languagePrompt.waitForExistence(timeout: 300) else {
            XCTFail("Module language selection did not appear")
            return false
        }

        let languageSwitch = webView.switches.matching(
            NSPredicate(format: "label BEGINSWITH[c] %@", language)
        ).firstMatch
        guard languageSwitch.waitForExistence(timeout: 300) else {
            XCTFail("\(language) was not available after the repository catalog update")
            return false
        }
        // Swiping while the catalog is still loading scrolls past the entry.
        let ready = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "hittable == YES"), object: languageSwitch
        )
        _ = XCTWaiter.wait(for: [ready], timeout: 30)
        for _ in 0..<12 {
            if languageSwitch.isHittable { break }
            webView.swipeUp()
        }
        guard languageSwitch.isHittable else {
            XCTFail("\(language) language switch was not hittable")
            return false
        }
        if (languageSwitch.value as? String) != "1" {
            languageSwitch.tap()
        }
        let selected = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "value == %@", "1"), object: languageSwitch
        )
        guard XCTWaiter.wait(for: [selected], timeout: 15) == .completed else {
            XCTFail("\(language) language was not selected")
            return false
        }

        let next = webView.menuItems["Next"].firstMatch
        guard next.waitForExistence(timeout: 15), next.isHittable else {
            XCTFail("Module assistant Next control was not hittable")
            return false
        }
        next.tap()
        let repositoryPrompt = webView.staticTexts.matching(
            NSPredicate(format: "label CONTAINS[c] %@", "Select at least one of the following SWORD repositories")
        ).firstMatch
        guard repositoryPrompt.waitForExistence(timeout: 60) else {
            XCTFail("Module repository selection did not appear")
            return false
        }

        let pattern = NSRegularExpression.escapedPattern(for: repository) + " \\([0-9]+\\)"
        let repositorySwitch = webView.switches.matching(NSPredicate(format: "label MATCHES %@", pattern)).firstMatch
        guard repositorySwitch.waitForExistence(timeout: 120) else {
            XCTFail("\(repository) repository switch was not found")
            return false
        }
        for _ in 0..<4 {
            if repositorySwitch.isHittable { break }
            webView.swipeUp()
        }
        guard repositorySwitch.isHittable else {
            XCTFail("\(repository) repository switch was not hittable")
            return false
        }
        if (repositorySwitch.value as? String) != "1" {
            repositorySwitch.tap()
        }
        let repositorySelected = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "value == %@", "1"), object: repositorySwitch
        )
        guard XCTWaiter.wait(for: [repositorySelected], timeout: 15) == .completed else {
            XCTFail("\(repository) repository was not selected")
            return false
        }
        guard next.isHittable else {
            XCTFail("Module assistant Next control was not hittable on the repository page")
            return false
        }
        next.tap()
        let modulePrompt = webView.staticTexts.matching(
            NSPredicate(format: "label BEGINSWITH[c] %@ AND label CONTAINS[c] %@", "Please choose", "to install")
        ).firstMatch
        guard modulePrompt.waitForExistence(timeout: 60) else {
            XCTFail("Module selection did not appear")
            return false
        }

        let filter = webView.textFields.matching(
            NSPredicate(format: "placeholderValue == %@", "Filter...")
        ).firstMatch
        guard filter.waitForExistence(timeout: 60), filter.isHittable else {
            XCTFail("Module filter was not accessible")
            return false
        }
        filter.tap()
        filter.typeText("[\(moduleCode)]")

        let module = webView.switches.matching(
            NSPredicate(format: "label ENDSWITH %@", "[\(moduleCode)]")
        ).firstMatch
        guard module.waitForExistence(timeout: 60), module.isHittable else {
            XCTFail("\(moduleCode) module switch was not accessible after filtering")
            return false
        }
        if (module.value as? String) != "1" {
            module.tap()
        }
        let moduleSelected = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "value == %@", "1"), object: module
        )
        guard XCTWaiter.wait(for: [moduleSelected], timeout: 15) == .completed else {
            XCTFail("\(moduleCode) module was not selected")
            return false
        }
        guard next.isHittable else {
            XCTFail("Module assistant Next control was not hittable on the module page")
            return false
        }
        next.tap()
        let installationHeading = webView.staticTexts.matching(
            NSPredicate(format: "label BEGINSWITH[c] %@", "Installing selected")
        ).firstMatch
        guard installationHeading.waitForExistence(timeout: 60) else {
            XCTFail("Module installation did not start")
            return false
        }
        let installed = webView.staticTexts["done"].firstMatch
        guard installed.waitForExistence(timeout: 360) else {
            XCTFail("\(moduleCode) installation did not report success")
            return false
        }

        // The role suffix is "web dialog" or "web dialogue", depending on the iOS version.
        let assistantDialog = webView.otherElements.matching(
            NSPredicate(format: "label BEGINSWITH %@", "Configure Bible Translations, web dialog")
        ).firstMatch
        let closeControl = assistantDialog.buttons["\u{f410}"].firstMatch
        let installationComplete = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "exists == YES AND hittable == YES"), object: closeControl
        )
        guard XCTWaiter.wait(for: [installationComplete], timeout: 360) == .completed else {
            XCTFail("Module assistant did not unlock after installation")
            return false
        }

        let finish = webView.menuItems["Finish"].firstMatch
        guard finish.waitForExistence(timeout: 30) else {
            XCTFail("Module assistant Finish control did not appear")
            return false
        }
        let finishReady = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "enabled == YES AND hittable == YES"), object: finish
        )
        guard XCTWaiter.wait(for: [finishReady], timeout: 360) == .completed else {
            XCTFail("Module assistant did not finish installing modules")
            return false
        }
        finish.tap()
        let assistantClosed = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "exists == NO"), object: installationHeading
        )
        guard XCTWaiter.wait(for: [assistantClosed], timeout: 60) == .completed else {
            XCTFail("Module assistant did not close after finishing installation")
            return false
        }
        return true
    }
}
