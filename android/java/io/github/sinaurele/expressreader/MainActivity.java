package io.github.sinaurele.expressreader;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Affiche l'application web embarquée et lui donne accès aux dossiers choisis par l'utilisateur. */
public final class MainActivity extends Activity {
    private static final int REQUEST_FOLDER = 1;
    private static final int REQUEST_FILE = 2;
    private static final String SOURCE_CODE = "https://github.com/SinAurele/express-reader";

    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private Library library;
    private LocalFiles localFiles;
    private final ExecutorService network = Executors.newSingleThreadExecutor();
    private Updater updater;
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;

    @Override
    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        library = new Library(getContentResolver());
        localFiles = new LocalFiles(getAssets(), library);
        updater = new Updater(this);
        Updater.listener = new Updater.Listener() {
            @Override public void onStatus(String json) {
                dispatch("android-update", json);
            }
        };

        web = new WebView(this);
        web.setBackgroundColor(Color.TRANSPARENT);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        // La page reste sans réseau, même si l'application a la permission pour se mettre à jour.
        settings.setBlockNetworkLoads(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setGeolocationEnabled(false);
        settings.setTextZoom(100);
        web.setWebViewClient(new LocalClient());
        web.setWebChromeClient(new FileChooser());
        // Sans danger ici : seules les pages embarquées dans l'APK peuvent être affichées.
        web.addJavascriptInterface(new Bridge(), "AndroidLibrary");
        setContentView(web);
        web.loadUrl(LocalFiles.ORIGIN + "/index.html");
    }

    @Override
    protected void onResume() {
        super.onResume();
        Updater.onForeground(this, true);
    }

    @Override
    protected void onPause() {
        Updater.onForeground(this, false);
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        Updater.listener = null;
        worker.shutdownNow();
        network.shutdownNow();
        web.destroy();
        super.onDestroy();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        // Retour ferme d'abord la fenêtre ouverte dans la page, sinon quitte l'application.
        web.evaluateJavascript(
            "(() => { const d = document.querySelector('dialog[open]'); d?.close(); return Boolean(d); })()",
            new ValueCallback<String>() {
                @Override public void onReceiveValue(String closed) {
                    if (!"true".equals(closed)) finish();
                }
            });
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (request == REQUEST_FILE && fileCallback != null) {
            fileCallback.onReceiveValue(uri == null ? null : new Uri[] {uri});
            fileCallback = null;
        } else if (request == REQUEST_FOLDER && uri != null) {
            try {
                getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (SecurityException refused) {
                emit("{\"error\":\"Android a refusé l’accès durable à ce dossier.\"}");
                return;
            }
            scan();
        }
    }

    private void scan() {
        if (worker.isShutdown()) return;
        worker.execute(new Runnable() {
            @Override public void run() {
                emit(library.scan());
            }
        });
    }

    /** Transmet du JSON à la page, sous forme d'événement « android-library ». */
    private void emit(String json) {
        dispatch("android-library", json);
    }

    private void dispatch(final String event, final String json) {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                if (isDestroyed()) return;
                web.evaluateJavascript(
                    "dispatchEvent(new CustomEvent('" + event + "', { detail: " + json + " }))", null);
            }
        });
    }

    private void open(Intent intent, int request) {
        try {
            startActivityForResult(intent, request);
        } catch (ActivityNotFoundException missing) {
            emit("{\"error\":\"Aucun gestionnaire de fichiers n’est disponible sur cet appareil.\"}");
        }
    }

    private void checkForUpdate() {
        if (network.isShutdown() || !updater.supported()) return;
        network.execute(new Runnable() {
            @Override public void run() {
                try {
                    String newer = updater.newerVersion();
                    Updater.emit(newer == null ? "current" : "available", newer == null ? "" : newer);
                } catch (Exception failed) {
                    Updater.emit("failed", "");
                }
            }
        });
    }

    /** Méthodes appelables par la page. Elles arrivent sur un autre fil que l'interface. */
    private final class Bridge {
        @JavascriptInterface
        public void addFolder() {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    open(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(
                        Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION),
                        REQUEST_FOLDER);
                }
            });
        }

        @JavascriptInterface
        public void removeFolder(String id) {
            library.removeFolder(id);
            scan();
        }

        @JavascriptInterface
        public void scan() {
            MainActivity.this.scan();
        }

        /** « 0.6.0 », ou une chaîne vide si cette version ne peut pas se mettre à jour. */
        @JavascriptInterface
        public String appVersion() {
            return updater.supported() ? updater.currentVersion() : "";
        }

        @JavascriptInterface
        public void checkUpdate() {
            checkForUpdate();
        }

        @JavascriptInterface
        public void installUpdate() {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    // Android demande d'autoriser une fois l'application à installer des mises à jour.
                    if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
                        try {
                            startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                Uri.parse("package:" + getPackageName())));
                        } catch (ActivityNotFoundException missing) {
                            Updater.emit("refused", "");
                            return;
                        }
                        Updater.emit("permission", "");
                        return;
                    }
                    network.execute(new Runnable() {
                        @Override public void run() {
                            try {
                                String newer = updater.newerVersion();
                                if (newer == null) {
                                    Updater.emit("current", "");
                                    return;
                                }
                                Updater.emit("downloading", newer);
                                updater.install(newer);
                            } catch (Exception failed) {
                                Updater.emit("failed", "");
                            }
                        }
                    });
                }
            });
        }

        @JavascriptInterface
        public void keepScreenOn(final boolean on) {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            });
        }

        /** « #rrggbb » : la barre de navigation prend la couleur de la barre du bas. */
        @JavascriptInterface
        public void setBarColor(final String color) {
            if (color == null || !color.matches("#[0-9a-fA-F]{6}")) return;
            runOnUiThread(new Runnable() {
                @Override
                @SuppressWarnings("deprecation")
                public void run() {
                    getWindow().setNavigationBarColor(Color.parseColor(color));
                }
            });
        }

        @JavascriptInterface
        public void setDark(final boolean dark) {
            runOnUiThread(new Runnable() {
                @Override
                @SuppressWarnings("deprecation")
                public void run() {
                    int background = dark ? 0xFF121113 : Color.WHITE;
                    getWindow().getDecorView().setBackgroundColor(background);
                    getWindow().setStatusBarColor(background);
                    getWindow().setNavigationBarColor(dark ? 0xFF211E24 : 0xFF19171B);
                    getWindow().getDecorView().setSystemUiVisibility(
                        dark ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
                }
            });
        }
    }

    private final class LocalClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            // Répond à tout, même par une erreur 404 : aucune requête ne part ailleurs.
            return localFiles.respond(request.getUrl());
        }

        @Override
        @SuppressWarnings("deprecation")
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            // Seul lien externe permis : le code source, confié au navigateur du téléphone.
            if (SOURCE_CODE.equals(url)) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (ActivityNotFoundException noBrowser) {
                    return true;
                }
            }
            return !url.startsWith(LocalFiles.ORIGIN + "/");
        }
    }

    private final class FileChooser extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = callback;
            // Beaucoup de téléphones ne connaissent pas le type EPUB : la page vérifie le format elle-même.
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
            try {
                startActivityForResult(intent, REQUEST_FILE);
                return true;
            } catch (ActivityNotFoundException missing) {
                fileCallback = null;
                return false;
            }
        }
    }
}
