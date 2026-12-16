# Publier le site du club sur GitHub Pages

Le site publie la vitrine, les actualités publiques et les archives déjà reprises du blog. À la demande du club, **les 123 fichiers d’images récupérés sont provisoirement hébergés avec le site sur GitHub Pages**, soit 8 534 026 octets (environ 8,53 Mo). Cloudinary n’est pas nécessaire pour cette publication.

Le dépôt public est **Leshippocampesdurobec/leshippocampesdurobec.github.io**, avec **GitHub Actions** comme source Pages. Le [site à sa nouvelle adresse](https://leshippocampesdurobec.github.io/) est actif depuis le **16 décembre 2026**. Ce compte et ce dépôt sont réservés au club.

La migration du compte et du dépôt est réalisée. La [PR nº 6](https://github.com/Leshippocampesdurobec/leshippocampesdurobec.github.io/pull/6) a été fusionnée et son [déploiement GitHub Pages](https://github.com/Leshippocampesdurobec/leshippocampesdurobec.github.io/actions/runs/49834195833) a réussi. L’accueil et l’écran d’accès protégé de l’administration ont été vérifiés en ligne. Le [compte rendu de migration](CHANGEMENT-ADRESSE.md) précise les opérations et les vérifications réalisées.

## Ce qui fonctionne sur Pages

| Élément | Hébergement et mise à jour |
| --- | --- |
| Présentation, activités, agenda de saison, contact | Fichiers du site sur GitHub Pages. Le contact prépare un e-mail dans la messagerie du visiteur. |
| Calendrier interactif `/agenda/` | Vues Mois et Agenda, recherche, filtres par activité, détails et exports `.ics` par événement, mois ou saison. Données gérées dans Pages CMS. |
| Archives importées, recherche et lecture | JSON et interface statique. Les 140 contenus repris comprennent 121 articles, 14 pages et 5 albums ; la reprise du blog reste partielle. |
| Actualités et albums publics supplémentaires | Éditeur Pages CMS connecté ; contenus dans `github-pages/content/news/` et `photos/`. Les anciens fichiers publics restent compatibles. |
| Images des actualités, fond du site et albums récupérés | Images dans `public/`, déclarées dans `github-pages/local-media.json` et servies par GitHub Pages. |
| Vidéos éventuelles | Hébergement externe et liens HTTPS. Aucune vidéo locale n’est incluse dans cette version. |
| Administration du contenu public | Formulaires intégrés dans `/admin/`, reliés au dépôt Leshippocampesdurobec/leshippocampesdurobec.github.io. Pages CMS reste disponible pour les collections configurées. |
| Fiches adhérents et documents confidentiels | Interface intégrée dans `/admin/`, avec accès vérifié par GitHub et stockage dans le dépôt privé Leshippocampesdurobec/Hippocampes-prive. Ces données ne sont jamais incluses dans la publication Pages. |
| Droits des administrateurs et collaborateurs | Gestion GitHub des collaborateurs et invitations, par dépôt. Le propriétaire gère les accès ; aucun rôle fin par rubrique n’est simulé. |
| Paiements | Aucun encaissement en ligne intégré. |

Le site public est statique. Son administration passe par `/admin/` et les API GitHub :
les contenus publics utilisent **Leshippocampesdurobec/leshippocampesdurobec.github.io**,
et les dossiers adhérents utilisent **Leshippocampesdurobec/Hippocampes-prive**.
Pages CMS reste un éditeur complémentaire des contenus publics. Aucun ancien espace
de gestion hébergé par ChatGPT n’est nécessaire à ce fonctionnement.

Les anciennes images qui n’avaient pas pu être récupérées du blog restent des liens vers leur source.

## 1. Configuration actuelle

Les sources sont à la racine du dépôt, avec `package.json`, `package-lock.json` et `.github/workflows/pages.yml`. Dans GitHub, **Settings → Pages → Build and deployment → Source** est réglé sur **GitHub Actions**.

La configuration publique dans `github-pages/site.config.json` est :

```json
{
  "basePath": "/",
  "siteUrl": "https://leshippocampesdurobec.github.io/",
  "domain": "",
  "mediaBaseUrl": "",
  "mediaMap": {},
  "clubUrl": ""
}
```

| Clé | Usage |
| --- | --- |
| `basePath` | `/` pour ce site de compte, sans sous-dossier. Le workflow utilise également le chemin retourné par GitHub Pages. |
| `siteUrl` | `https://leshippocampesdurobec.github.io/` pour les constructions locales. GitHub Actions fournit la valeur réelle par `PAGES_SITE_URL`. |
| `domain` | Vide tant qu’aucun domaine propre n’est configuré. |
| `mediaBaseUrl` | Base HTTPS facultative pour des médias externalisés en conservant leurs chemins. |
| `mediaMap` | Correspondance facultative entre les chemins des médias et leurs URL HTTPS externes. |
| `clubUrl` | À laisser vide. Les anciens liens d’espace club sont désactivés dans l’interface GitHub Pages. |

Les variables `PAGES_BASE_PATH`, `PAGES_DOMAIN`, `PAGES_MEDIA_BASE_URL` et
`PAGES_MEDIA_MAP_FILE` peuvent fournir ces paramètres à la construction.
`PAGES_SITE_URL` fournit l’adresse publique complète au sitemap et aux URL
canoniques. Une ancienne valeur `PAGES_CLUB_URL` ne réactive aucun lien dans
l’interface statique. Ces réglages sont publics ; aucun secret Cloudinary n’est
nécessaire au site ou au workflow Pages.

Le dépôt contient uniquement les sources et contenus publics du site. Les données adhérents, documents privés, fichiers `.env`, clés, sessions et bases de données restent hors du dépôt public.

## 2. Gérer les images locales

`github-pages/local-media.json` déclare les **123 chemins d’images actuellement servis par GitHub Pages**. Chaque fichier doit exister dans `public/`, avec un chemin commençant par `/images/` ou `/media/archive/`. Les vidéos ne sont pas autorisées dans cette liste.

`github-pages/media-inventory.json` conserve l’inventaire des images récupérées, avec leurs tailles et empreintes SHA-256. Les contrôles vérifient les fichiers déclarés et leur présence dans le site construit. Une image de la liste locale reste servie par GitHub Pages même si `mediaMap` ou `mediaBaseUrl` contient une correspondance pour elle.

Pour les nouvelles photos de l’éditeur, utiliser `public/images/publications/` : elles sont contrôlées et incluses automatiquement. Formats JPG, JPEG, PNG, WebP et GIF, maximum 5 Mio par fichier. Les vidéos et liens symboliques sont refusés.

Pour ajouter manuellement une image en dehors de ce dossier :

1. Placer le fichier dans `public/images/` ou `public/media/archive/`.
2. Ajouter son chemin public, par exemple `/images/sortie-club.jpg`, dans `github-pages/local-media.json`.
3. Utiliser ce chemin dans le contenu concerné, puis enregistrer la modification dans le dépôt.

Les documents publics PDF et le calendrier ICS restent dans `public/media/archive/` ; ils ne font pas partie de la liste d’images.

## 3. Construire et publier sans Cloudinary

Avec **Node.js 24**, depuis la racine du dépôt :

```sh
npm ci
npm run typecheck
node scripts/check-pages-media-config.mjs
npm run build
npm run check
```

Le résultat est `outputs/hippocampes-github-pages/www/`. La construction de production copie les images locales déclarées. Elle exige une URL externe uniquement pour les médias requis qui ne sont pas déclarés locaux. Avec les 123 images présentes et déclarées, aucune configuration Cloudinary n’est attendue.

Le workflow `.github/workflows/pages.yml` effectue les contrôles puis transmet uniquement le dossier `www` à Pages. La publication est limitée au dépôt `Leshippocampesdurobec/leshippocampesdurobec.github.io` pour éviter un déploiement avec une identité provisoire. Dans ce dépôt, une modification de `main` déclenche la publication ; un lancement manuel est aussi possible dans **Actions → Publier le site du club sur GitHub Pages → Run workflow**.

Vérifier la réussite du travail **deploy**, puis ouvrir le site. Un contrôle de code réussi ou un travail de publication ignoré ne signifie pas que le site est en ligne. Le message `Publication en attente des médias` reste utile si un futur média n’a ni copie locale déclarée ni URL externe valide.

Les pages d’archives, d’actualités et `/agenda/` disposent de fichiers HTML pour que leurs liens directs fonctionnent. L’agenda possède son titre, sa description, son URL canonique et une entrée dans le sitemap. Les chemins des liens, images et documents partent de la racine `/`. `npm run check` vérifie aussi la page physique et les métadonnées de l’agenda.

## 4. Mettre à jour les contenus

- Les archives reprises résident dans `public/content/archive-index.json` et `public/content/entries/`.
- Les nouvelles actualités publiques de Pages CMS utilisent `github-pages/content/news/*.json`.
- Les photos des nouveaux albums utilisent `github-pages/content/photos/*.json`, regroupées par nom d’album.
- La présentation, les coordonnées, les horaires, l’agenda, les cartes historiques et la FAQ utilisent `github-pages/content/site-settings.json`.
- Les anciens fichiers `public-club.json` et `public-media.json` restent pris en charge. Les identifiants des nouvelles entrées viennent du nom de fichier ; le renommage est désactivé dans l’éditeur pour préserver les liens.

Le [guide d’administration](ADMINISTRATION.md) décrit l’usage quotidien et les permissions approuvées. Pages CMS avait été activé le 28 novembre 2026 sur le dépôt du club. Son autorisation sur le dépôt renommé n’a pas été recontrôlée ; la vérifier lors de sa prochaine utilisation. Les images du calendrier et des trois récits d’accueil sont sélectionnables dans la bibliothèque `public/images/publications/` ; leurs originaux restent conservés pour les archives.

### Calendrier de saison

Dans **Le site et l’agenda → Saison**, renseigner les dates de début et de fin. Dans **Agenda**, chaque événement utilise une date de début, une éventuelle date de fin **inclusive**, une catégorie et un statut : `scheduled` (prévu), `confirmed` (confirmé) ou `tentative` (à confirmer). Les heures facultatives sont au format `HH:MM`, dans le fuseau `Europe/Paris`. Laisser les heures inconnues vides. Les deux créneaux hebdomadaires restent sans date et ne créent aucune occurrence.

L’accueil conserve un aperçu limité à ces deux créneaux et aux trois prochains événements datés hors jours fériés. Le calendrier complet conserve le lien vers le programme d’origine et les annonces sources ; la correction de Conflans au 11 avril 2027 est retenue.

Les exports `.ics` peuvent être importés dans un agenda personnel. Le mois exporté inclut toutes ses dates, indépendamment des filtres visuels. Les imports sont ponctuels et ne constituent pas une synchronisation avec Google Agenda ou un abonnement. Une date sans horaire est exportée comme repère à la journée. Les dates provisoires restent signalées comme telles.

Enregistrer les modifications dans Pages CMS ou directement dans le dépôt pour
reconstruire et publier le site. Le contenu éditorial et les médias doivent être
destinés à une publication publique.

## 5. Déplacer les images vers Cloudinary plus tard

Cette migration est facultative. Elle peut se faire progressivement tout en conservant les photos des actualités dans GitHub.

1. Importer les images choisies dans le compte Cloudinary du club, ou chez l’hébergeur média retenu.
2. Récupérer leurs **véritables URL HTTPS publiques** et vérifier qu’elles affichent bien les images attendues.
3. Renseigner ces URL dans `mediaMap` de `github-pages/site.config.json`. Une base `mediaBaseUrl` convient aussi si les chemins `images/...` et `media/archive/...` sont conservés exactement.
4. Retirer **uniquement les chemins externalisés** de `github-pages/local-media.json`. Cette étape est nécessaire, car la liste locale est prioritaire sur les URL externes.
5. Construire, contrôler, publier puis vérifier sur le site les images, le fond et les albums concernés.
6. Après cette vérification, retirer du dépôt les copies devenues inutiles. Conserver l’inventaire et les correspondances d’URL. Une sauvegarde des originaux reste utile.

Les **7 fichiers d’images des actualités et articles illustrés** à conserver localement selon la préférence actuelle du club sont :

```text
/images/activites-piscine-2026.jpg
/images/reprise-club-2026.jpg
/images/sortie-nemo-2026.jpg
/media/archive/0b5029b91de07bd7084c2fc5.jpg
/media/archive/9301a6aa51fcb174bf36b901.jpg
/media/archive/bab0b513fb09bb8fdaf49f61.jpg
/media/archive/d2c24cf9bbf27149c98059f3.jpg
```

La version statique utilise les URL publiques des médias. Les identifiants permettant d’importer ou d’administrer Cloudinary ne doivent pas être ajoutés au dépôt. Le simple déplacement d’une vidéo ne crée pas de lecteur vidéo supplémentaire dans le site.

## 6. Ajouter un nom de domaine

L’adresse gratuite en `.github.io` suffit pour publier. Un domaine propre peut être acheté séparément et configuré plus tard ; aucun achat n’est nécessaire pour cette version.

Une fois le domaine choisi et acheté au nom du club :

1. Vérifier sa propriété dans les réglages Pages du compte GitHub du club avec l’enregistrement TXT fourni par GitHub.
2. Renseigner le domaine dans **Settings → Pages → Custom domain**, ainsi que dans `domain` pour la construction du site. Un domaine propre utilise le chemin racine `/`.
3. Chez le registrar, appliquer les enregistrements indiqués par GitHub : `CNAME` de `www` vers `leshippocampesdurobec.github.io` et enregistrements `A` ou `ALIAS`/`ANAME` appropriés pour le domaine sans `www`. La cible CNAME ne contient aucun chemin.
4. Une fois les DNS et le certificat prêts, vérifier **Enforce HTTPS** et contrôler les liens directs ainsi que les images.

La messagerie sur le domaine est un service distinct de GitHub Pages. Si une messagerie existe déjà, conserver ses enregistrements MX/TXT.

## Documentation officielle

- [Présentation de GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)
- [Publication avec GitHub Actions](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)
- [Domaines personnalisés](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/about-custom-domains-and-github-pages)
- [Configuration des DNS](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site)
- [Vérification du domaine](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/verifying-your-custom-domain-for-github-pages)
- [HTTPS](https://docs.github.com/en/pages/getting-started-with-github-pages/securing-your-github-pages-site-with-https)
