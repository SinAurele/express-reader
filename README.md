# Express Reader

<p align="center"><img src="docs/express-reader.png" alt="Express Reader : les lettres « p » et « a » en rouge, alignées entre deux repères" width="480"></p>

**Lisez vos livres un mot à la fois, sans bouger les yeux.**

Express Reader affiche le texte mot après mot, au même endroit. Une lettre colorée sert de point fixe au
regard, et vous choisissez la vitesse. Aucun compte, aucune publicité, aucun traceur : vos livres restent sur
votre appareil.

**[Essayer dans le navigateur](https://sinaurele.github.io/express-reader/)** ·
**[Télécharger l'application Android](https://github.com/SinAurele/express-reader/releases/latest)**

## Ce que vous pouvez faire

- Ouvrir un livre EPUB ou PDF sans protection (DRM), un fichier `.txt` ou un texte collé.
- Régler la vitesse, de 100 à 1000 mots par minute, avec des pauses sur la ponctuation.
- Passer d'un chapitre ou d'une phrase à l'autre, et reprendre là où vous étiez.
- Garder le texte affiché sous le mot, et toucher un mot pour y aller.
- Lire de jour ou de nuit, et choisir vos couleurs.
- Ranger vos livres : les renommer, les supprimer. Sur Android, ajouter des dossiers entiers.
- Lire sans connexion Internet.

## Installer

**Android** : téléchargez le fichier `.apk` de la
[dernière version](https://github.com/SinAurele/express-reader/releases/latest) puis ouvrez-le. L'application ne
vient pas du Play Store : Android demande d'autoriser l'installation depuis votre navigateur. Sur certains
téléphones Samsung, le « Bloqueur automatique » doit être désactivé le temps de l'installation, et de nouveau
à chaque mise à jour.
Pour la suite, *Réglages > Vérifier les mises à jour* signale une nouvelle version et ouvre son téléchargement.

**iPhone et iPad** : ouvrez le [site](https://sinaurele.github.io/express-reader/) dans Safari, puis
*Partager > Sur l'écran d'accueil*.

**Ordinateur** : ouvrez le [site](https://sinaurele.github.io/express-reader/) et, dans Chrome ou Edge,
installez-le depuis le menu du navigateur.

## À savoir avant de commencer

La lecture rapide convient surtout aux textes faciles. Sans retour en arrière naturel, on retient moins bien les
détails quand la vitesse monte : commencez vers 350 mots par minute et ralentissez si le texte est dense.

## Limites

Pas de livres protégés par DRM. Les images des livres sont ignorées.

Un PDF décrit une mise en page, pas un texte suivi : sa reconstruction est approximative.

- Un PDF numérisé (images de pages) ne contient pas de texte : il est refusé.
- Les tableaux, formules et légendes sont lus à la suite du texte.
- Les notes de bas de page sont lues à l'endroit où elles se trouvent.
- Certains PDF en chinois, japonais ou coréen peuvent rester illisibles.
- Il faut un navigateur récent ; sur un vieux téléphone, mettre à jour « Android System WebView ».

## Vos données

Les livres ne sont jamais envoyés sur Internet. L'application Android ne se connecte qu'à GitHub, et seulement
quand vous lui demandez de vérifier les mises à jour. Détails dans [SECURITY.md](SECURITY.md).

## Licence

[Apache 2.0](LICENSE) : le code peut être utilisé, modifié et redistribué, y compris dans un produit payant.
Toute redistribution doit conserver les mentions du fichier [NOTICE](NOTICE), qui citent ce projet.

Pour contribuer ou construire l'application : [DEVELOPPEMENT.md](DEVELOPPEMENT.md).
