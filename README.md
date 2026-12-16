# Les Hippocampes du Robec — site public

Sources du site du club pour le dépôt **Leshippocampesdurobec/leshippocampesdurobec.github.io** et GitHub Pages.
Ce compte et ce dépôt sont propres au club.

## Adresse et publication

La migration de l’adresse est réalisée depuis le **16 décembre 2026**. Le compte et le dépôt existants ont été renommés ; voir [le compte rendu du changement d’adresse](docs/CHANGEMENT-ADRESSE.md).

Le [site public](https://leshippocampesdurobec.github.io/) est actif à sa nouvelle adresse depuis cette date.
Le dépôt est public et la source **Settings → Pages → Source : GitHub Actions**
est activée. Le premier déploiement public a été vérifié le 27 novembre 2026.
Un nom de domaine payant est facultatif.

La [PR nº 6](https://github.com/Leshippocampesdurobec/leshippocampesdurobec.github.io/pull/6) a été fusionnée et son [déploiement GitHub Pages](https://github.com/Leshippocampesdurobec/leshippocampesdurobec.github.io/actions/runs/49834195833) a réussi. L’accueil et l’écran d’accès protégé de l’administration ont été vérifiés en ligne.

Le workflow vérifie le code, les images et les fichiers construits, puis publie le
site. Il faut vérifier la réussite de l’étape de déploiement dans **Actions** :
un contrôle de code réussi ne signifie pas, à lui seul, que le site est en ligne.

## Publication provisoire sans Cloudinary

Les **128 fichiers d’images conservés**, soit **9 314 338 octets (environ 9,31 Mo)**,
sont conservés dans `public/` et déclarés dans `github-pages/local-media.json`.
GitHub Pages sert provisoirement ces images, y compris le fond du site, les albums
et les **7 fichiers des actualités et articles illustrés déjà repris**.
La publication de cette version ne demande aucun compte Cloudinary ni URL média externe.

Les nouvelles photos déposées par l’éditeur sont conservées dans
`public/images/publications/` et reconnues automatiquement par la publication.
JPG, JPEG, PNG, WebP et GIF sont acceptés jusqu’à 5 Mio par image.
Les images historiques continuent d’utiliser la liste locale existante.

Cloudinary reste une option pour la suite. Une migration consiste à importer les
images choisies, vérifier leurs URL HTTPS, renseigner `mediaMap` dans
`github-pages/site.config.json`, puis retirer **ces seuls chemins** de la liste
locale. Une image présente dans cette liste reste prioritairement servie par
GitHub Pages. Les 7 fichiers des actualités peuvent ainsi rester locaux pendant
que les autres images sont déplacées. Voir le guide avant de supprimer les copies
du dépôt. Les vidéos éventuelles restent hébergées séparément.

## Contenus et mises à jour

- Les 140 contenus d’archives déjà repris : 121 articles, 14 pages et 5 albums.
- Les archives dans `public/content/`.
- Les actualités de l’éditeur dans `github-pages/content/news/`.
- Les photos et vidéos externes des nouveaux albums dans `github-pages/content/photos/`.
- La présentation, les coordonnées et l’agenda dans `github-pages/content/site-settings.json`.
- Les anciens fichiers `public-club.json` et `public-media.json` restent compatibles.
- Les documents publics PDF et le calendrier ICS dans `public/media/archive/`.

La reprise du blog reste partielle. Les images anciennes qui n’avaient pas pu être
récupérées restent des liens vers leur source.

## Administration

L’[administration intégrée](https://leshippocampesdurobec.github.io/admin/) propose des formulaires pour les actualités, les photos, le calendrier, les documents et les informations du club. Les contenus publics sont conservés dans **Leshippocampesdurobec/leshippocampesdurobec.github.io** et publiés par GitHub Actions.

Les fiches adhérents et les pièces privées utilisent le dépôt **privé Leshippocampesdurobec/Hippocampes-prive**, jamais le dossier de publication de ce dépôt. L’accès est vérifié par GitHub à chaque opération privée. **Accès et droits** permet au propriétaire de gérer les collaborateurs et les invitations par dépôt ; aucun rôle fin par rubrique n’est simulé.

La page [Documents](https://leshippocampesdurobec.github.io/documents/) donne directement accès au dossier d’adhésion vierge 2026–2027, au règlement, aux statuts et à la documentation TIV. Les nouveaux PDF publics sont conservés dans `public/documents/fichiers/` et leurs fiches dans `github-pages/content/documents/`.

La connexion de l’éditeur utilise un jeton en mémoire dans l’onglet. Le propriétaire peut utiliser un jeton à accès fin limité aux deux dépôts ; les collaborateurs d’un dépôt personnel utilisent un jeton classique dont la portée est plus large. Les permissions et les limites sont détaillées dans le [guide d’administration](docs/ADMINISTRATION.md). Pages CMS reste configuré pour les collections de `.pages.yml` ; son autorisation sur le dépôt renommé n’a pas été recontrôlée.

Les liens **Voir le site** et **Retour au site** ouvrent toujours le site public GitHub Pages. Le site et les données du club restent indépendants de tout projet professionnel.

## Photos et vidéos

La page [Photos & vidéos](https://leshippocampesdurobec.github.io/photos-videos/)
est gérée par **Photos et albums** dans l’administration : albums, titres,
légendes, ordre, photos et liens vidéo. Les vidéos restent chez leur hébergeur
(YouTube, Vimeo, MP4/WebM externe ou lien HTTPS). Aucun fichier vidéo n’est
ajouté à GitHub Pages et les lecteurs ne se chargent qu’après un clic.
Les cinq albums historiques restent accessibles depuis une section Archives ;
leurs anciennes pages ne deviennent pas des fiches de la nouvelle photothèque.

## Agendas et accès membres

L’agenda comporte les vues **Public**, **Cordir** et **Entraînement**. Les deux
vues privées sont préparées mais verrouillées tant que le service de connexion
par e-mail du club n’est pas activé. Les droits Cordir sont explicites ; ceux des
entraîneurs dépendent des diplômes affectés. Ils ne donnent pas accès à
l’administration. Le [guide des agendas privés](docs/AGENDAS-PRIVES.md) décrit
l’état réel, la configuration et les vérifications à faire avant activation.

L’administration affiche uniquement son écran de connexion avant vérification
d’un administrateur GitHub autorisé. Le compte propriétaire conserve ses droits.

## Construction locale

Avec Node.js 24 :

```sh
npm ci
npm run typecheck
node scripts/check-pages-media-config.mjs
npm run build
npm run check
```

La construction de production accepte les images locales déclarées et vérifiées.
Une URL externe n’est nécessaire que pour un média qui n’est pas déclaré local.
Le résultat destiné à Pages est `outputs/hippocampes-github-pages/www/`.

Voir [le guide complet](docs/GITHUB-PAGES.md) pour les médias, la publication
et l’ajout éventuel d’un nom de domaine.
