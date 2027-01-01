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

async function switchToWebview(driver, timeoutMs = 120000) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
        const contexts = await driver.getContexts();
        const webview = contexts.find(context => typeof context === 'string' && context.toLowerCase().startsWith('webview'));
        if (webview) {
            await driver.switchContext(webview);
            return webview;
        }
        await driver.pause(500);
    }
    throw new Error(`No WebView context found: ${JSON.stringify(await driver.getContexts())}`);
}

module.exports = { switchToWebview };