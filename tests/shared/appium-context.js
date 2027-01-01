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