package io.github.sinaurele.expressreader;

import android.content.res.AssetManager;
import android.net.Uri;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

/** Répond aux requêtes de la page : fichiers embarqués, ou livre d'un dossier autorisé. */
final class LocalFiles {
    /** Domaine que Google réserve à cet usage : il ne correspond à aucun site. */
    static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final String BOOKS = "/_book/";
    private static final String POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; "
        + "img-src 'self'; worker-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'";

    private final AssetManager assets;
    private final Library library;

    LocalFiles(AssetManager assets, Library library) {
        this.assets = assets;
        this.library = library;
    }

    WebResourceResponse respond(Uri url) {
        String path = url.getPath();
        if (!ORIGIN.equals(url.getScheme() + "://" + url.getAuthority()) || path == null) return notFound();
        try {
            InputStream body = path.startsWith(BOOKS)
                ? library.open(path.substring(BOOKS.length()))
                : assets.open("web" + path);
            return response(200, "OK", mimeType(path), body);
        } catch (IOException | RuntimeException missing) {
            return notFound();
        }
    }

    private static WebResourceResponse notFound() {
        return response(404, "Not Found", "text/plain", new ByteArrayInputStream(new byte[0]));
    }

    private static WebResourceResponse response(int status, String reason, String type, InputStream body) {
        Map<String, String> headers = new HashMap<>();
        // Un worker (celui qui lit les PDF) n'hérite pas de la règle inscrite dans index.html.
        headers.put("Content-Security-Policy", POLICY);
        headers.put("X-Content-Type-Options", "nosniff");
        headers.put("Cache-Control", "no-store");
        return new WebResourceResponse(type, "utf-8", status, reason, headers, body);
    }

    private static String mimeType(String path) {
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".js")) return "text/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".woff2")) return "font/woff2";
        return "application/octet-stream";
    }
}
