package fr.amaout.cinehub;

import android.app.Activity;
import android.app.UiModeManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.WindowInsets;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.util.LinkedHashMap;
import java.util.Map;

public class MainActivity extends Activity {
    private static final String SITE = "https://amaout.github.io/cinehub/";
    private static final String ERREUR = "<meta name=viewport content='width=device-width'>"
            + "<body style='background:#0e1a1c;color:#f1efe6;font:18px sans-serif;padding:10vw'>"
            + "<p>CinéHub n'a pas pu se charger. Vérifie la connexion Internet.</p>"
            + "<button autofocus style='font:inherit;padding:12px 20px' onclick=\"location.href='"
            + SITE + "'\">Réessayer</button>";

    /** Domaine du lien : nom affiché, puis applis possibles (TV et téléphone). */
    private static final Map<String, String[]> APPLIS = new LinkedHashMap<>();
    static {
        APPLIS.put("netflix.com", new String[]{"Netflix", "com.netflix.ninja", "com.netflix.mediaclient"});
        APPLIS.put("primevideo.com", new String[]{"Prime Video", "com.amazon.amazonvideo.livingroom",
                "com.amazon.avod.thirdpartyclient", "com.amazon.avod"});
        APPLIS.put("amazon.", new String[]{"Prime Video", "com.amazon.amazonvideo.livingroom",
                "com.amazon.avod.thirdpartyclient", "com.amazon.avod"});
        APPLIS.put("disneyplus.com", new String[]{"Disney+", "com.disney.disneyplus"});
        APPLIS.put("canalplus.com", new String[]{"Canal+", "com.canal.android.canal"});
        APPLIS.put("tv.apple.com", new String[]{"Apple TV", "com.apple.atve.androidtv.appletv"});
        APPLIS.put("shahid.mbc.net", new String[]{"Shahid", "net.mbc.shahidTV", "net.mbc.shahid"});
    }

    private WebView web;
    private boolean tv;

    @Override
    protected void onCreate(Bundle etat) {
        super.onCreate(etat);
        tv = ((UiModeManager) getSystemService(UI_MODE_SERVICE)).getCurrentModeType()
                == Configuration.UI_MODE_TYPE_TELEVISION
                || getPackageManager().hasSystemFeature(PackageManager.FEATURE_LEANBACK);
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.fond));
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (r.getUrl().toString().startsWith(SITE)) return false;
                ouvrir(r.getUrl());
                return true;
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) {
                    v.loadDataWithBaseURL(SITE, ERREUR, "text/html", "utf-8", null);
                }
            }
        });
        if (Build.VERSION.SDK_INT >= 30) {
            // Android 15 dessine sous les barres système : on réserve leur place
            web.setOnApplyWindowInsetsListener((v, i) -> {
                android.graphics.Insets b = i.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                ((android.view.View) v.getParent()).setPadding(b.left, b.top, b.right, b.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(web);
        web.requestFocus();
        if (etat == null || web.restoreState(etat) == null) web.loadUrl(SITE);
    }

    @Override
    protected void onSaveInstanceState(Bundle etat) {
        super.onSaveInstanceState(etat);
        web.saveState(etat);
    }

    private void ouvrir(Uri lien) {
        if (!"https".equals(lien.getScheme()) && !"http".equals(lien.getScheme())) return;
        String hote = lien.getHost() == null ? "" : lien.getHost();
        String[] appli = null;
        for (Map.Entry<String, String[]> e : APPLIS.entrySet()) {
            if (hote.contains(e.getKey())) {
                appli = e.getValue();
                break;
            }
        }
        // 1. le titre, directement dans l'appli du service
        if (appli != null) {
            for (int i = 1; i < appli.length; i++) {
                if (lancer(voir(lien).setPackage(appli[i]).putExtra("source", "30"))) return;
            }
        }
        // 2. toute autre appli qui déclare ce lien, sauf un navigateur
        if (Build.VERSION.SDK_INT >= 30
                && lancer(voir(lien).addFlags(Intent.FLAG_ACTIVITY_REQUIRE_NON_BROWSER))) return;
        // 3. l'accueil de l'appli, si elle est installée
        if (appli != null) {
            for (int i = 1; i < appli.length; i++) {
                Intent accueil = getPackageManager().getLeanbackLaunchIntentForPackage(appli[i]);
                if (accueil == null) accueil = getPackageManager().getLaunchIntentForPackage(appli[i]);
                if (accueil != null && lancer(accueil)) {
                    dire(appli[0] + " ne permet pas d'ouvrir ce titre directement : cherche-le dans l'appli.");
                    return;
                }
            }
        }
        // 4. le navigateur
        if (tv && appli != null) dire("L'appli " + appli[0] + " n'est pas installée.");
        else if (!lancer(voir(lien))) dire("Aucune appli ne peut ouvrir ce lien.");
    }

    private static Intent voir(Uri lien) {
        return new Intent(Intent.ACTION_VIEW, lien).addCategory(Intent.CATEGORY_BROWSABLE);
    }

    private boolean lancer(Intent i) {
        try {
            startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return true;
        } catch (ActivityNotFoundException | SecurityException e) {
            return false;
        }
    }

    private void dire(String texte) {
        Toast.makeText(this, texte, Toast.LENGTH_LONG).show();
    }

    @Override
    public boolean onKeyDown(int code, KeyEvent e) {
        if (code != KeyEvent.KEYCODE_BACK) return super.onKeyDown(code, e);
        web.evaluateJavascript("window.retourAppli ? retourAppli() : false", traite -> {
            if (!"true".equals(traite)) finish();
        });
        return true;
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }
}
