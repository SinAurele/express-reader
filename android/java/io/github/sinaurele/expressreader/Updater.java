package io.github.sinaurele.expressreader;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.os.Build;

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
 * Mise à jour demandée par l'utilisateur : seule partie de l'application qui utilise le réseau.
 * Android n'installe le fichier que s'il porte la même signature que l'application en place.
 */
final class Updater {
    private static final String LATEST = "https://api.github.com/repos/SinAurele/express-reader/releases/latest";
    private static final String DOWNLOADS = "https://github.com/SinAurele/express-reader/releases/download/";
    private static final Pattern TAG = Pattern.compile("v(\\d{1,3})\\.(\\d{1,2})\\.(\\d{1,2})");

    /** Reçoit l'état de l'installation ; null quand l'écran est fermé. */
    interface Listener {
        void onStatus(String json);
    }

    static volatile Listener listener;

    // Fil de l'interface seulement. Android bloque l'ouverture d'un écran quand l'application est en arrière-plan.
    private static boolean foreground;
    private static Intent pendingConfirmation;

    static void onForeground(Context activity, boolean visible) {
        foreground = visible;
        if (visible && pendingConfirmation != null) {
            Intent confirm = pendingConfirmation;
            pendingConfirmation = null;
            activity.startActivity(confirm);
        }
    }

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

    /** Télécharge l'APK directement dans l'installateur d'Android, qui demandera confirmation. */
    void install(String version) throws IOException {
        PackageInstaller installer = context.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params =
            new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(context.getPackageName());
        int id = installer.createSession(params);
        boolean committed = false;
        try (PackageInstaller.Session session = installer.openSession(id)) {
            HttpURLConnection connection = connect(DOWNLOADS + "v" + version + "/ExpressReader-" + version + ".apk");
            try (InputStream body = connection.getInputStream();
                 OutputStream file = session.openWrite("app.apk", 0, -1)) {
                copy(body, file, 100 * 1024 * 1024);
                session.fsync(file);
            } finally {
                connection.disconnect();
            }
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= 31) flags |= PendingIntent.FLAG_MUTABLE;
            Intent result = new Intent(context, Result.class);
            session.commit(PendingIntent.getBroadcast(context, id, result, flags).getIntentSender());
            committed = true;
        } finally {
            if (!committed) installer.abandonSession(id);
        }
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

    static void emit(String state, String version) {
        emit(state, version, "");
    }

    static void emit(String state, String version, String reason) {
        Listener current = listener;
        if (current == null) return;
        try {
            current.onStatus(new JSONObject().put("state", state).put("version", version).put("reason", reason).toString());
        } catch (JSONException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    /** Réponse de l'installateur. Non exporté : aucune autre application ne peut l'appeler. */
    public static final class Result extends BroadcastReceiver {
        @Override
        @SuppressWarnings("deprecation")
        public void onReceive(Context context, Intent intent) {
            int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
                if (confirm == null) {
                    emit("refused", "");
                    return;
                }
                confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                // La page est prévenue : ses boutons ne restent pas bloqués sur le téléchargement.
                emit("confirm", "");
                if (foreground) context.startActivity(confirm);
                else pendingConfirmation = confirm;
            } else if (status != PackageInstaller.STATUS_SUCCESS) {
                // « Annulée » couvre aussi le refus d'une vérification (Play Protect) : on montre la raison d'Android.
                String reason = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
                emit(status == PackageInstaller.STATUS_FAILURE_ABORTED ? "cancelled" : "refused", "",
                    reason == null ? "" : reason);
            }
        }
    }
}
