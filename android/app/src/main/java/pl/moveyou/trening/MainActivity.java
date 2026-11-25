package pl.moveyou.trening;

import android.os.Bundle;
import androidx.webkit.WebSettingsCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // Aplikacja ma własny ciemny wygląd: system w trybie ciemnym nie może przyciemniać kolorów
        // (inaczej limonkowe akcenty MOVEYOU robią się ciemnozielone).
        if (getBridge() != null && WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
            WebSettingsCompat.setAlgorithmicDarkeningAllowed(getBridge().getWebView().getSettings(), false);
        }
    }
}
