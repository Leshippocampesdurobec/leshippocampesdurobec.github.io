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

L’[administration intégrée](https://leshippocampesdurobec.github.io/admin/) propose des formulaires pour les actualités, les photos, le calendrier, les documents, les informations du club et le suivi des inscriptions et versements. Les contenus publics sont conservés dans **Leshippocampesdurobec/leshippocampesdurobec.github.io** et publiés par GitHub Actions.

Les fiches adhérents, les pièces, les événements réservés au club et le registre `club/participation.json` utilisent le dépôt **privé Leshippocampesdurobec/Hippocampes-prive**, jamais le dossier de publication de ce dépôt. L’accès administrateur est vérifié par GitHub à chaque opération privée. **Accès et droits** permet au propriétaire de gérer les collaborateurs et les invitations par dépôt ; aucun rôle fin par rubrique n’est simulé.

La page [Documents](https://leshippocampesdurobec.github.io/documents/) donne directement accès au dossier d’adhésion vierge 2026–2027, au règlement, aux statuts et à la documentation TIV. Les nouveaux PDF publics sont conservés dans `public/documents/fichiers/` et leurs fiches dans `github-pages/content/documents/`.

La connexion de l’éditeur utilise un jeton en mémoire dans l’onglet. Le propriétaire peut utiliser un jeton à accès fin limité aux deux dépôts ; les collaborateurs d’un dépôt personnel utilisent un jeton classique dont la portée est plus large. Les permissions et les limites sont détaillées dans le [guide d’administration](docs/ADMINISTRATION.md). Pages CMS reste configuré pour les collections de `.pages.yml` ; son autorisation sur le dépôt renommé n’a pas été recontrôlée.

Les liens **Voir le site** et **Retour au site** ouvrent toujours le site public GitHub Pages. Le site et les données du club restent indépendants de tout projet professionnel.

## Rôles et équipe du club

**Adhérents → Gérer les rôles** permet de créer les fonctions de l’association, de les ordonner et de les attribuer à une ou plusieurs personnes. Les adhérents non archivés ayant des rôles apparaissent automatiquement dans [L’équipe du club](https://leshippocampesdurobec.github.io/le-club/#equipe), avec une carte par personne et ses fonctions ordonnées. Les filtres de rôles se cumulent avec ceux des diplômes et avec la copie des e-mails.

Le catalogue et les affectations restent privés dans `club/roles.json`. Seuls les noms et les intitulés des rôles sont publiés dans `github-pages/content/team.json`. Les coordonnées et droits d’accès restent privés et ne sont pas modifiés par ces fonctions. L’interface indique tout enregistrement privé réussi dont la publication publique doit être relancée.

## Photos et vidéos

La page [Photos & vidéos](https://leshippocampesdurobec.github.io/photos-videos/)
est gérée par la rubrique **Photos & vidéos** dans l’administration. Choisissez
**Créer un album**, donnez-lui un nom, puis ajoutez des photos ou des vidéos dans
sa fiche. Les titres, légendes et l’ordre des médias se modifient dans cet album.
Un album vide reste visible dans l’administration, sans apparaître sur le site
public tant qu’il ne contient aucun média. Les images déjà présentes sur le site
restent disponibles séparément pour les réutiliser dans un album ou une actualité.
Les noms d’album sont comparés sans distinction de casse ou d’espaces multiples.
Les vidéos restent chez leur hébergeur
(YouTube, Vimeo, MP4/WebM externe ou lien HTTPS). Aucun fichier vidéo n’est
ajouté à GitHub Pages et les lecteurs ne se chargent qu’après un clic.
Les archives du blog restent dans la rubrique Archives, indépendante de cette galerie.

## Trois profils d’accès

| Profil | Connexion et usage |
| --- | --- |
| Public | Sans compte : pages du club, actualités, médias, documents publics et agenda public. |
| Membre | Compte par e-mail vérifié, lié à une fiche active et non archivée : espace membre, rendez-vous autorisés, inscriptions personnelles et consultation de son propre suivi. |
| Administrateur | Compte GitHub autorisé en écriture sur les deux dépôts : contenus publics, dossiers privés, participants et versements. |

La connexion membre ne donne aucun accès à `/admin/`. CODIR et Entraînement
sont des autorisations supplémentaires du profil Membre, pas des profils
administrateurs. Le compte propriétaire GitHub conserve ses droits.

## Agendas, sorties et inscriptions

L’agenda comporte quatre audiences : **Public**, **Membres**, **CODIR** et
**Entraînement**. Tout compte membre actif et lié ouvre l’agenda Membres ; CODIR
demande une autorisation explicite, et Entraînement dépend des diplômes affectés.
Les événements publics existants conservent leurs identifiants et leur audience.

La page [Activités](https://leshippocampesdurobec.github.io/activites/#prochaines-sorties),
dans **Explorer & partager**, reprend les sorties datées en cours ou à venir du
même agenda, avec les mêmes identifiants. Elle distingue les sorties publiques
des sorties réservées aux membres. L’[Espace membre](https://leshippocampesdurobec.github.io/membres/)
regroupe la connexion et les inscriptions personnelles. Le calendrier permet
également l’inscription aux autres événements datés non fériés lorsque le club
en ouvre les inscriptions.

Les interfaces et le service sont préparés dans cette version, mais **le service
membre n’est pas déployé et `github-pages/member-calendar.config.json` conserve
`enabled: false`**. La publication sur GitHub Pages ne crée aucun compte, n’envoie
aucune invitation et n’active pas les inscriptions par e-mail. Les écrans de
première activation et de mot de passe oublié sont préparés ; le projet Auth,
les modèles d’e-mail et l’expéditeur SMTP restent à configurer et à vérifier
avec un compte pilote avant l’ouverture.

Après activation, chaque membre pourra s’inscrire ou annuler sa propre
participation aux événements accessibles. L’administration prépare les tarifs
et suit les versements reçus, les acomptes et les soldes dans
`club/participation.json`, exclusivement privé. **Le tarif total et l’acompte
doivent être renseignés avant l’ouverture** : saisir `0` pour un événement
gratuit ou sans acompte. Les cycles d’inscription, les tarifs acceptés et les
paiements sont conservés ; une correction ajoute une contre-écriture et ne
déclenche aucun remboursement bancaire.

Supabase Auth vérifie l’identité ; la fonction serveur relit les droits sur
GitHub et n’entretient pas de copie des dossiers dans une base applicative.
Les jetons GitHub de lecture et d’écriture sont séparés, conservés côté serveur
et limités au dépôt privé. Aucun secret n’est ajouté à Pages. Cette architecture
vise un petit club à faible volume ; les quotas GitHub doivent être suivis.

Le [guide des agendas et de l’espace membre](docs/AGENDAS-PRIVES.md) décrit
l’activation, les permissions, les garanties de concurrence et leurs limites.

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
