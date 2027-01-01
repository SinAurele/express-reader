package io.github.sinaurele.expressreader;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Recherche d'une nouvelle version, à la demande : seule partie de l'application qui utilise le réseau.
 * Rien n'est téléchargé ni installé ici : le navigateur s'en charge.
 */
final class Updater {
    private static final String LATEST = "https://api.github.com/repos/SinAurele/express-reader/releases/latest";
    private static final String DOWNLOADS = "https://github.com/SinAurele/express-reader/releases/download/";
    private static final Pattern TAG = Pattern.compile("v(\\d{1,3})\\.(\\d{1,2})\\.(\\d{1,2})");

    private final Context context;

    Updater(Context context) {
        this.context = context.getApplicationContext();
    }

    /** La version d'essai change de clé à chaque construction : elle ne peut pas se mettre à jour. */
    boolean supported() {
        return !context.getPackageName().endsWith(".test");
    }

    String currentVersion() {
        return info().versionName;
    }

    /** Renvoie la dernière version publiée si elle est plus récente, sinon null. */
    String newerVersion() throws IOException, JSONException {
        HttpURLConnection connection = connect(LATEST);
        try (InputStream body = connection.getInputStream()) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            copy(body, bytes, 1024 * 1024);
            String tag = new JSONObject(bytes.toString("UTF-8")).getString("tag_name");
            Matcher parts = TAG.matcher(tag);
            if (!parts.matches()) throw new IOException("Étiquette inattendue");
            // Même calcul que dans android/build.sh.
            int code = Integer.parseInt(parts.group(1)) * 10000 + Integer.parseInt(parts.group(2)) * 100
                + Integer.parseInt(parts.group(3));
            return code > currentCode() ? tag.substring(1) : null;
        } catch (FileNotFoundException nothingPublished) {
            return null;
        } finally {
            connection.disconnect();
        }
    }

    /** Adresse de l'APK d'une version renvoyée par newerVersion(). */
    static String downloadUrl(String version) {
        return DOWNLOADS + "v" + version + "/ExpressReader-" + version + ".apk";
    }

    private static HttpURLConnection connect(String address) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        connection.setConnectTimeout(15000);
        connection.setReadTimeout(30000);
        connection.setRequestProperty("User-Agent", "ExpressReader");
        return connection;
    }

    private static void copy(InputStream from, OutputStream to, long limit) throws IOException {
        byte[] buffer = new byte[65536];
        long total = 0;
        for (int read = from.read(buffer); read != -1; read = from.read(buffer)) {
            total += read;
            if (total > limit) throw new IOException("Fichier trop gros");
            to.write(buffer, 0, read);
        }
    }

    private PackageInfo info() {
        try {
            return context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
        } catch (PackageManager.NameNotFoundException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    @SuppressWarnings("deprecation")
    private int currentCode() {
        return info().versionCode;
    }
}
