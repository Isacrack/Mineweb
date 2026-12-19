package es.iescraft.movil;

import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // El portal del PC se sirve por HTTP en la red local (y el puente 26.2
        // usa ws://): permitir contenido mixto para que la WebView no lo bloquee.
        WebView webView = this.bridge.getWebView();
        webView.getSettings().setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        webView.getSettings().setMediaPlaybackRequiresUserGesture(false);
    }
}
