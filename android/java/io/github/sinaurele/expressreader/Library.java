package io.github.sinaurele.expressreader;

import android.content.ContentResolver;
import android.content.Intent;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayDeque;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Dossiers de livres. Android conserve lui-même la liste des dossiers autorisés ;
 * l'application ne voit rien d'autre du téléphone.
 */
final class Library {
    private static final int MAX_DEPTH = 8;
    private static final int MAX_BOOKS = 5000;
    private static final String[] COLUMNS = {
        Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE,
        Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED,
    };

    private final ContentResolver resolver;
    /** Livres trouvés au dernier relevé : la page ne peut demander que ceux-là. */
    private volatile Map<String, Uri> known = new ConcurrentHashMap<>();

    Library(ContentResolver resolver) {
        this.resolver = resolver;
    }

    InputStream open(String id) throws IOException {
        Uri uri = known.get(id);
        InputStream stream = uri == null ? null : resolver.openInputStream(uri);
        if (stream == null) throw new FileNotFoundException();
        return stream;
    }

    void removeFolder(String id) {
        for (UriPermission permission : resolver.getPersistedUriPermissions()) {
            Uri tree = permission.getUri();
            if (hash(tree.toString()).equals(id)) {
                resolver.releasePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            }
        }
    }

    /** Parcourt tous les dossiers et renvoie {"folders":[{id,name,available,books:[{id,name,size}]}]}. */
    String scan() {
        // Le relevé précédent reste utilisable tant que le nouveau n'est pas terminé.
        Map<String, Uri> found = new ConcurrentHashMap<>();
        JSONArray folders = new JSONArray();
        try {
            for (UriPermission permission : resolver.getPersistedUriPermissions()) {
                if (permission.isReadPermission()) folders.put(scanFolder(permission.getUri(), found));
            }
            known = found;
            return new JSONObject().put("folders", folders).toString();
        } catch (JSONException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    private JSONObject scanFolder(Uri tree, Map<String, Uri> found) throws JSONException {
        String rootId = DocumentsContract.getTreeDocumentId(tree);
        JSONArray books = new JSONArray();
        boolean available = true;
        ArrayDeque<String[]> pending = new ArrayDeque<>();
        pending.add(new String[] {rootId, "0"});
        while (!pending.isEmpty() && found.size() < MAX_BOOKS) {
            String[] folder = pending.remove();
            int depth = Integer.parseInt(folder[1]);
            Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, folder[0]);
            try (Cursor cursor = resolver.query(children, COLUMNS, null, null, null)) {
                if (cursor == null) {
                    available &= depth > 0;
                    continue;
                }
                while (cursor.moveToNext() && found.size() < MAX_BOOKS) {
                    String documentId = cursor.getString(0);
                    String name = cursor.getString(1);
                    if (documentId == null || name == null) continue;
                    if (Document.MIME_TYPE_DIR.equals(cursor.getString(2))) {
                        if (depth < MAX_DEPTH) pending.add(new String[] {documentId, String.valueOf(depth + 1)});
                    } else if (isBook(name)) {
                        Uri uri = DocumentsContract.buildDocumentUriUsingTree(tree, documentId);
                        // La taille et la date font partie de l'identifiant : un fichier remplacé est relu.
                        String id = hash(uri + "|" + cursor.getLong(3) + "|" + cursor.getLong(4));
                        found.put(id, uri);
                        books.put(new JSONObject().put("id", id).put("name", name).put("size", cursor.getLong(3)));
                    }
                }
            } catch (RuntimeException unavailable) {
                // Dossier supprimé ou carte SD retirée : on le signale sans bloquer les autres.
                available &= depth > 0;
            }
        }
        return new JSONObject()
            .put("id", hash(tree.toString()))
            .put("name", folderName(rootId))
            .put("available", available)
            .put("books", books);
    }

    private static boolean isBook(String name) {
        String lower = name.toLowerCase(Locale.ROOT);
        return !lower.startsWith(".") && (lower.endsWith(".epub") || lower.endsWith(".pdf") || lower.endsWith(".txt"));
    }

    /** « primary:Documents/Livres » devient « Documents/Livres ». */
    private static String folderName(String documentId) {
        String name = documentId.substring(documentId.indexOf(':') + 1);
        return name.isEmpty() ? documentId : name;
    }

    private static String hash(String text) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder();
            for (int i = 0; i < 16; i++) hex.append(String.format(Locale.ROOT, "%02x", digest[i]));
            return hex.toString();
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }
}
