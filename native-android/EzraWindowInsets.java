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

package net.ezrabibleapp.cordova;

import android.graphics.Rect;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewTreeObserver;
import android.widget.FrameLayout;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import org.apache.cordova.CordovaPlugin;

/**
 * App-local Android Cordova feature for handling edge-to-edge window insets
 * around the Cordova WebView, particularly on Android 15 (API 35) and later.
 *
 * <p>The feature is registered with {@code onload=true} and its source is copied
 * into the generated Android project by the repository's {@code config.xml}.
 * It is not a separately installed npm plugin, exposes no JavaScript API, and
 * does not affect iOS.</p>
 *
 * <p>At initialization, the plugin wraps the WebView in an {@link InsetContainer}
 * unless it already has that parent. It applies the combined safe left and
 * right insets for navigation bars and display cutouts, and applies the safe
 * bottom inset only while the keyboard is hidden. When the IME is visible,
 * {@code cordova-plugin-ionic-keyboard} is responsible for resizing the
 * content above it; additional bottom padding here would double-count the
 * keyboard space. Top navigation-bar and cutout insets are forwarded to the
 * WebView.</p>
 *
 * <p>A global-layout listener checks whether the WebView is fully visible and
 * toggles the {@code android-window-insets} class on the document's root
 * {@code <html>} element to reflect that state. It refreshes the marker after
 * page loads as well as native layout changes, including for older WebViews
 * that may report a viewport larger than the clipped native view. The listener
 * is removed when the plugin is destroyed.</p>
 *
 * <p>If content overlaps system bars or a display cutout after a Cordova
 * platform update, verify that {@code config.xml} still registers this feature
 * with {@code onload=true} and copies the class into the generated Android
 * project.</p>
 */
public class EzraWindowInsets extends CordovaPlugin {
    private ViewTreeObserver.OnGlobalLayoutListener layoutListener;
    private Boolean fullyVisible;

    private static class InsetContainer extends FrameLayout {
        InsetContainer(android.content.Context context) {
            super(context);
        }
    }

    @Override
    protected void pluginInitialize() {
        View webView = this.webView.getView();
        ViewGroup parent = (ViewGroup) webView.getParent();
        InsetContainer container;

        if (parent instanceof InsetContainer) {
            container = (InsetContainer) parent;
        } else {
            container = new InsetContainer(cordova.getActivity());
            ViewGroup.LayoutParams layoutParams = webView.getLayoutParams();
            int index = parent.indexOfChild(webView);
            parent.removeViewAt(index);
            parent.addView(container, index, layoutParams);
            container.addView(webView, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        }

        ViewCompat.setOnApplyWindowInsetsListener(container, (view, windowInsets) -> {
            int navigationBars = WindowInsetsCompat.Type.navigationBars();
            int displayCutout = WindowInsetsCompat.Type.displayCutout();
            Insets navigation = windowInsets.getInsets(navigationBars);
            Insets cutout = windowInsets.getInsets(displayCutout);
            Insets safe = windowInsets.getInsets(navigationBars | displayCutout);
            boolean keyboardVisible = windowInsets.isVisible(WindowInsetsCompat.Type.ime());

            // The keyboard plugin already resizes the content above the IME.
            view.setPadding(safe.left, 0, safe.right, keyboardVisible ? 0 : safe.bottom);
            return new WindowInsetsCompat.Builder(windowInsets)
                    .setInsets(navigationBars, Insets.of(0, navigation.top, 0, 0))
                    .setInsets(displayCutout, Insets.of(0, cutout.top, 0, 0))
                    .build();
        });
        ViewCompat.requestApplyInsets(container);

        layoutListener = () -> updateLayoutMarker(false);
        webView.getViewTreeObserver().addOnGlobalLayoutListener(layoutListener);
    }

    @Override
    public Object onMessage(String id, Object data) {
        if ("onPageFinished".equals(id)) {
            updateLayoutMarker(true);
        }
        return null;
    }

    @Override
    public void onDestroy() {
        if (layoutListener != null && webView.getView().getViewTreeObserver().isAlive()) {
            webView.getView().getViewTreeObserver().removeOnGlobalLayoutListener(layoutListener);
        }
    }

    private void updateLayoutMarker(boolean force) {
        View view = webView.getView();
        Rect visible = new Rect();
        if (!view.getGlobalVisibleRect(visible) || view.getWidth() == 0 || view.getHeight() == 0) {
            return;
        }

        boolean isFullyVisible = visible.width() == view.getWidth()
                && visible.height() == view.getHeight();
        // Some older WebViews report a viewport larger than their clipped native view.
        if (force || fullyVisible == null || fullyVisible != isFullyVisible) {
            fullyVisible = isFullyVisible;
            // A layout can happen before the document exists; onPageFinished applies the class then.
            webView.getEngine().evaluateJavascript(
                    "document.documentElement && document.documentElement.classList.toggle("
                            + "'android-window-insets', " + isFullyVisible + ");", null);
        }
    }
}
