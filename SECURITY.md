# Sécurité

## Signaler une faille

Utiliser *Security > Report a vulnerability* sur GitHub plutôt qu'un ticket public.

## Principes

| Risque | Protection |
| --- | --- |
| Fuite des livres ou de la lecture | Aucun envoi, aucun compte, aucun traceur. La page a interdiction de contacter un serveur (`connect-src 'none'`). |
| Livre contenant du code | Seul le texte est extrait et affiché comme texte. La CSP bloque tout script étranger au site. |
| PDF contenant du JavaScript | Jamais lancé : le module de PDF.js qui l'exécute n'est pas embarqué. La CSP n'autorise ni `eval` ni WebAssembly. |
| Livre piégé (« bombe » zip) | 150 Mo par fichier, 80 Mo de texte décompressé, 20 000 éléments, entités XML du fichier ignorées. PDF : 5 000 pages et 20 millions de caractères. |
| Attaque du serveur | Fichiers statiques seulement : ni PHP, ni base de données, ni formulaire d'envoi. |
| Dépendance compromise | Deux à l'exécution (JSZip et PDF.js), copiées dans le dépôt et comparées aux paquets verrouillés. Police hébergée localement. |
| Application Android | Lecture seule, limitée aux dossiers choisis. Seules les pages embarquées s'affichent, et elles restent sans réseau. |
| Mise à jour | Permission Internet, utilisée par le seul code Java et à la demande, pour lire le numéro de la dernière version sur GitHub. Le téléchargement passe par le navigateur et l'application n'a pas le droit d'installer. Android n'accepte la mise à jour que signée avec la même clé. |
| Chaîne de déploiement | Actions figées par empreinte, jeton en lecture seule par défaut. Aucun mot de passe d'hébergement chez GitHub. Clé de signature réservée à l'environnement `release`. |

## Ce qui n'est pas couvert

GitHub Pages n'applique pas `.htaccess` : la protection contre l'inclusion du site dans une autre page n'y est pas active. Les autres règles de la CSP sont dans la page elle-même.

Les livres sont enregistrés en clair dans le navigateur : une personne qui a accès à la session peut les lire.
