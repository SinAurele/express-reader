# Développer Express Reader

Pour présenter et utiliser l’application, voir le [README](README.md).

## Développer

Il faut Node.js 22 ou plus récent.

```
npm ci --ignore-scripts
npm start            # http://localhost:8080
npm test             # tests unitaires
npm run vendor       # recopie JSZip et PDF.js après une mise à jour
npm run test:e2e     # tests dans Chrome (hors ligne, sécurité, lecture)
```

| Emplacement | Rôle |
| --- | --- |
| `src/js/text.js` | Découpage en mots, lettre fixe, durées, chapitres (sans DOM) |
| `src/js/epub.js` | Lecture des EPUB, avec limites de taille |
| `src/js/pdf.js` | Lecture des PDF avec PDF.js, chargé seulement quand il sert |
| `src/js/pdf-text.js` | Reconstruction du texte d'un PDF : colonnes, paragraphes, césures, chapitres (sans DOM) |
| `src/js/player.js` | Rythme de défilement, sans lien avec l'interface |
| `src/js/storage.js` | Livres, positions et réglages dans le navigateur |
| `src/js/app.js` | Interface |
| `src/sw.js` | Fonctionnement hors ligne |
| `src/.htaccess` | HTTPS et en-têtes de sécurité (Apache) |
| `scripts/build.js` | `src/` vers `dist/` (site) et `build/android-web/` (APK), sans dépendance |

## Application Android

`npm run apk` construit `build/ExpressReader-VERSION-essai.apk`, avec les outils du SDK Android, Java et `zip`
(sous Windows : dans WSL). L'APK d'essai s'installe à côté de la version finale.

L'application n'utilise Internet que pour la mise à jour, à la demande (voir plus bas). Elle ne lit que les dossiers choisis par
l'utilisateur, sous-dossiers compris. Android interdit de choisir la racine du stockage ou le dossier
Téléchargements lui-même : créer par exemple `Documents/Livres`.

| Emplacement | Rôle |
| --- | --- |
| `android/java/.../MainActivity.java` | Affiche les pages embarquées, relie la page au téléphone |
| `android/java/.../Library.java` | Dossiers autorisés et liste des livres |
| `android/java/.../LocalFiles.java` | Fournit les fichiers à la page, sans réseau |
| `android/java/.../Updater.java` | Recherche d'une nouvelle version publiée |
| `src/js/update.js` | Côté page |
| `src/js/folders.js` | Côté page |

### Mettre à jour depuis l'application

*Réglages > Vérifier les mises à jour* interroge la dernière version publiée dans *Releases*. S'il y en a une,
*Télécharger la mise à jour* ouvre son APK dans le navigateur ; l'utilisateur l'ouvre pour l'installer.
L'application n'installe rien elle-même : ce droit la faisait signaler par Play Protect.

Cela ne concerne que l'APK signé. La version d'essai, dont la clé change, ne cherche pas de mise à jour.

### Publier une version

1. Une seule fois, créer la clé de signature, **hors du dépôt**, et en garder une copie sûre. Sans elle, plus aucune mise à jour n'est possible.

   ```
   keytool -genkeypair -keystore release.keystore -alias express-reader -keyalg RSA -keysize 4096 -validity 10000
   ```

2. Sur GitHub, créer l'environnement `release` avec validation manuelle, limité aux étiquettes `v*`, et ses secrets `KEYSTORE_PASSWORD` et `KEYSTORE_BASE64`. En PowerShell, ce dernier se copie avec :

   ```
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("$PWD\release.keystore")) | Set-Clipboard
   ```

3. À chaque version : changer `version` dans `package.json`, puis `git tag v0.6.1` et `git push origin v0.6.1`. L'APK signé apparaît dans *Releases*.

## Site web

Chaque modification de `main` est testée, puis mise en ligne par GitHub Pages si les tests passent.

1. *Settings > Pages > Source* : choisir « GitHub Actions ».
2. *Settings > Secrets and variables > Actions > Variables* : ajouter `PAGES_ENABLED` = `true`.
3. Facultatif, pour utiliser son propre domaine : créer chez son fournisseur une entrée CNAME vers `sinaurele.github.io`, puis saisir ce domaine dans *Settings > Pages* et cocher *Enforce HTTPS*.

Le site fonctionne aussi sur un hébergement Apache ordinaire : `npm run build`, puis copier `dist/` à la main.

Le site s'installe comme une application : menu de Chrome sur Android et ordinateur, Partager puis « Sur l'écran d'accueil » dans Safari sur iPhone.
