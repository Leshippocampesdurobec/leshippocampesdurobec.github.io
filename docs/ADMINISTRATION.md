# Administrer le site des Hippocampes

## Une interface de gestion dans le site

Le bouton **Administration** ouvre [l’espace d’administration du club](https://leshippocampesdurobec.github.io/admin/). Il regroupe le tableau de bord, les adhérents, les diplômes, les documents publics et privés, les actualités, la photothèque, l’agenda, les sorties et inscriptions, les informations du club et les accès des responsables. Les contenus publics sont enregistrés dans **Leshippocampesdurobec/leshippocampesdurobec.github.io**, branche **main**, puis publiés par GitHub Pages. Les membres, diplômes, pièces nominatives, événements privés et participations utilisent exclusivement **Leshippocampesdurobec/Hippocampes-prive**.

Le lien **Voir le site** reste accessible et ouvre toujours [le site public](https://leshippocampesdurobec.github.io/).

## Public, membre et administrateur

Le site distingue trois profils : le **Public** consulte les contenus ouverts sans compte ; le **Membre** utilise un compte par e-mail pour ses rendez-vous et ses propres inscriptions ; l’**Administrateur** utilise GitHub pour gérer les contenus et les dossiers. Les autorisations CODIR et Entraînement complètent le profil Membre et ne donnent aucun droit administrateur.

La préparation de l’espace membre est livrée avec les écrans de connexion, de première activation et de mot de passe oublié, mais son service externe **n’est pas encore déployé**. Le fichier `github-pages/member-calendar.config.json` conserve **`enabled: false`**. Le projet Auth, les comptes réels, les invitations et l’expéditeur SMTP doivent être configurés et vérifiés avant activation. Enregistrer des droits ou des conditions d’inscription dans l’administration ne crée pas de compte et n’envoie pas de message.

## Accès réservé aux administrateurs

L’espace affiche seulement un écran de connexion avant autorisation. Le tableau de bord, les formulaires et les données ne sont chargés qu’après vérification de l’identité GitHub et de l’accès administrateur aux **deux dépôts du club**. Un éditeur du dépôt public seul, un adhérent ordinaire, un membre CODIR ou un entraîneur ne peut pas ouvrir l’espace. Pour le compte propriétaire, utiliser un **jeton personnel GitHub à permissions fines** (*fine-grained personal access token*) :

1. Se connecter à GitHub avec le compte du club **Leshippocampesdurobec**.
2. Dans les paramètres GitHub, ouvrir **Developer settings → Personal access tokens → Fine-grained tokens**.
3. Créer un jeton avec **Leshippocampesdurobec** comme propriétaire, choisir **Only select repositories** et sélectionner **leshippocampesdurobec.github.io** pour le site et **Hippocampes-prive** pour les dossiers du club.
4. Autoriser **Repository permissions → Contents → Read and write**. La lecture des métadonnées du dépôt est ajoutée automatiquement par GitHub ; aucune permission de workflow n’est nécessaire. La rubrique séparée **Accès et droits**, réservée au propriétaire, demande aussi **Administration → Read and write** pour gérer les invitations.
5. Copier le jeton dans le champ de connexion de l’administration et valider. L’identité retournée par GitHub est affichée après vérification.

Cette connexion par jeton est distincte de la session ouverte sur github.com. Elle ne réutilise pas automatiquement les autorisations de Pages CMS. Le jeton reste uniquement en mémoire dans l’onglet : il n’est enregistré ni dans les fichiers du site, ni dans le stockage local du navigateur. Il est envoyé uniquement à l’API officielle GitHub et supprimé à la déconnexion ou au rechargement de la page.

Ne pas placer le jeton dans une URL, un article ou un fichier du dépôt. Pour le propriétaire, il peut rester limité aux deux dépôts du club et avoir une durée adaptée à son usage.

## Comptes des responsables invités

Chaque responsable utilise son propre compte GitHub. Une fonction associative renseignée dans une fiche adhérent ne donne **aucun droit technique**. Le propriétaire désigne un administrateur dans **Accès et droits** en autorisant les deux dépôts ; la personne doit accepter les deux invitations GitHub.

GitHub ne permet pas à un collaborateur d’utiliser un jeton à accès fin sur un dépôt personnel appartenant à un autre utilisateur. Pour les formulaires intégrés, le collaborateur utilise un jeton classique avec la portée `repo`, les deux dépôts étant nécessaires. Ce dernier périmètre peut aussi couvrir ses autres dépôts privés. La clé n’est jamais conservée durablement par le site ; utiliser une durée courte et la révoquer après usage. Le propriétaire peut conserver un jeton à accès fin limité aux dépôts du club.

## Adhérents

La rubrique **Adhérents** gère l’identité, la date de naissance, les coordonnées, l’adresse, la saison, les diplômes, les formations en préparation, les groupes, le statut du dossier, la réception du formulaire d’adhésion, le numéro et l’échéance de la licence, l’assurance, l’échéance du CACI et le contact d’urgence. Ne pas y renseigner de diagnostic ni les réponses d’un questionnaire médical.

La liste est recherchable, filtrable par diplôme et exportable en CSV à la demande de l’administrateur. Une fiche peut être archivée puis rétablie. Ses documents sont consultables depuis la fiche. Les données ne sont chargées qu’après vérification par GitHub de l’accès administrateur sur le dépôt privé **Leshippocampesdurobec/Hippocampes-prive**, et sont effacées de la mémoire de l’interface à la déconnexion.

L’accès aux dossiers privés couvre tous les adhérents pour les responsables autorisés. Pour ouvrir cette interface d’administration, le compte doit aussi disposer de l’accès au dépôt public. Un éditeur du site public seul et un membre ordinaire ne reçoivent pas ces droits automatiquement. La fonction associative renseignée dans une fiche ne donne aucun droit de connexion.

## Préparer le compte d’un membre

Dans la fiche, **Autorisations du membre** permet de cocher **Autoriser l’espace membre, les sorties et les inscriptions** et **Autoriser l’agenda CODIR**, puis d’enregistrer ces choix même sans compte associé. Les lignes cochées changent de couleur et les cartes indiquent si les droits sont préparés ou prêts pour le compte associé. La désactivation de l’espace membre suspend aussi les accès CODIR et Entraînement, sans effacer les choix préparés.

**Association du compte de connexion** contient le champ technique facultatif. Le laisser vide tant que le compte n’est pas créé ; ne pas y saisir un pseudonyme GitHub ou une adresse e-mail. Pour associer un compte existant, renseigner l’UUID fourni par le service d’authentification. Une valeur invalide est signalée et peut être retirée sans perdre les autorisations cochées. Le retrait d’une association coupe l’accès effectif, tout en conservant les choix préparés.

Ces choix ne créent pas de compte et n’activent pas le service de connexion. Celui-ci reste désactivé dans la configuration livrée ; l’interface le signale explicitement. Les droits ne deviennent utilisables qu’avec le service activé, une identité authentifiée et liée à cette fiche, l’accès membre autorisé et une fiche non archivée.

Après la mise en service, les premières invitations se préparent depuis **Supabase → Authentication → Users → Send invitation**, avec l’adresse personnelle vérifiée par le club. Copier l’UUID de ce compte dans la bonne fiche, puis enregistrer ses autorisations. L’adhérent reçoit un lien, clique sur **Continuer**, choisit lui-même son mot de passe et revient à la connexion. Un lien **Mot de passe oublié** lui permet ensuite de demander une récupération. L’administration du site ne comporte pas encore de bouton d’envoi d’invitation. Les étapes de configuration et les modèles d’e-mail figurent dans le [guide de l’espace membre](AGENDAS-PRIVES.md#invitation-et-mot-de-passe).

Le droit **CODIR** est explicite. Le droit **Entraînement** provient d’au moins un diplôme affecté au membre et marqué comme ouvrant cet accès. Le retrait du dernier diplôme concerné retire cette autorisation. Aucun diplôme n’est déduit automatiquement d’une fonction associative ou d’une information importée. Une fiche archivée ou désactivée ne donne plus accès à l’espace membre.

Les membres consultent seulement leurs propres inscriptions et montants de suivi ; ils n’obtiennent ni la liste des adhérents, ni les documents privés, ni un accès au dépôt GitHub. Le [guide de l’espace membre](AGENDAS-PRIVES.md) détaille les prérequis réels d’activation.

## Créer et affecter des diplômes

Le catalogue des diplômes est commun aux fiches et reste privé. Il peut commencer vide : aucun diplôme n’est déduit automatiquement d’un niveau ancien, d’un code d’export ou d’une formation en préparation.

1. Dans **Adhérents → Diplômes**, choisir **Créer un diplôme**, saisir son nom, sa catégorie et une description facultative, puis enregistrer.
2. Ouvrir une fiche membre et cocher un ou plusieurs diplômes. La création d’un nouveau diplôme depuis la fiche permet de le créer et de l’affecter au même enregistrement.
3. Pour une affectation en groupe, cocher les membres souhaités dans la liste puis choisir **Affecter un diplôme**. L’ajout conserve leurs autres diplômes. Un retrait enlève uniquement les diplômes choisis.
4. Le catalogue permet de modifier le nom, la catégorie et la description. Le même identifiant reste attaché aux membres, ce qui évite de perdre leurs affectations lors d’un renommage.
5. Supprimer un diplôme retire aussi ses affectations des fiches, dans une seule opération. L’écran indique le nombre de membres concernés avant confirmation. Les versions antérieures restent dans l’historique privé GitHub.

Les filtres acceptent un ou plusieurs diplômes : **Au moins un** sélectionne les membres possédant l’un des diplômes cochés ; **Tous** retient ceux qui les possèdent tous. Un filtre permet également de retrouver les membres sans diplôme renseigné. La sélection des résultats sert à l’affectation en groupe ou à l’export privé.

## Rôles et équipe du club

Dans **Adhérents → Gérer les rôles**, créer les fonctions de l’association, les modifier ou les supprimer. Les flèches **Monter** et **Descendre** fixent l’ordre de présentation. Le premier rôle place ses titulaires en tête ; à rôle égal, les membres sont classés par nom puis prénom.

Dans une fiche adhérent, cocher une ou plusieurs fonctions dans **Rôles dans l’équipe du club**. Un rôle peut aussi être créé et affecté directement depuis la fiche. Pour agir sur plusieurs personnes, cocher les adhérents puis choisir **Affecter un rôle** ou **Retirer un rôle**. Les filtres de rôles se cumulent avec les filtres de diplômes ; **Copier les e-mails** reprend les résultats affichés.

Les adhérents non archivés ayant au moins un rôle apparaissent sur [L’équipe du club](https://leshippocampesdurobec.github.io/le-club/#equipe), une seule fois chacun, avec tous leurs rôles dans l’ordre choisi. Les noms et les intitulés de rôles sont publics. Les coordonnées, descriptions internes des rôles, diplômes et identifiants restent privés. Les rôles d’association n’accordent aucun accès administrateur, CODIR ou Entraînement.

L’enregistrement d’une affectation, d’un changement de nom, d’un renommage de rôle, d’un ordre ou d’un archivage actualise la présentation de l’équipe. Le bandeau indique l’avancement. Si les fiches privées sont enregistrées mais que la publication échoue, **Réessayer la publication** reprend les données actuelles sans obliger à ressaisir les rôles. La publication GitHub Pages peut ensuite prendre quelques minutes.

Le catalogue et les affectations sont conservés dans le fichier privé `club/roles.json`. Les fiches `club/members.json` gardent leur format compatible avec la connexion membre existante. Seule une projection limitée aux noms et rôles est écrite dans `github-pages/content/team.json` puis exposée dans `content/public-team.json`.

## Importer des membres

L’import privé accepte un fichier JSON normalisé avec les membres et, si le fichier en contient explicitement, un catalogue de diplômes. L’aperçu indique les fiches à ajouter et les doublons détectés avant enregistrement. L’import ajoute les nouvelles fiches et conserve celles qui existent déjà ; il ne remplace pas leurs données. Les licences et l’identité servent à identifier les doublons, jamais une adresse email familiale seule.

Le fichier transmis le 16 décembre 2026 est repris sans attribuer de diplôme, conformément à la demande du club. Les codes présents dans l’export restent de simples informations source. La saison et les validations absentes ne sont pas inventées ; les dates CACI dont la nature est ambiguë restent à vérifier dans les notes administratives. Aucun registre membre ni fichier d’import n’est enregistré dans le dépôt public.

## Documents publics et dossier d’adhésion

La page [Documents](https://leshippocampesdurobec.github.io/documents/) regroupe les formulaires vierges et les ressources publiques. Le dossier officiel **2026–2027** déjà présent dans les archives est proposé directement : six pages, à imprimer et compléter. Il comprend la feuille d’inscription, la charte et les documents médicaux vierges. Le bouton de la page **Le club** suit la fiche d’adhésion de la saison.

Dans **Documents → Documents publics**, ajouter ou modifier une fiche, importer un PDF de 5 Mio maximum ou choisir un document déjà présent. Confirmer que le document est destiné à tous les visiteurs avant sa publication. Les fiches sont enregistrées dans `github-pages/content/documents/` ; les nouveaux PDF sont dans `public/documents/fichiers/`. Le PDF et sa fiche sont enregistrés ensemble. Retirer une fiche de la page ne purge pas son fichier ni l’historique GitHub.

## Documents privés

**Documents → Documents privés** permet d’importer une pièce administrative (PDF, JPEG, PNG ou WebP, 5 Mio maximum), de la rattacher à un adhérent, de la classer par saison et catégorie, de la télécharger, de la modifier ou de l’archiver. Les fichiers restent dans **Hippocampes-prive** et ne sont jamais ajoutés à la publication GitHub Pages.

Le rattachement à un adhérent sert au classement : il ne crée pas un accès personnel pour cet adhérent. Les responsables autorisés sur le dépôt privé voient tous les dossiers. Les questionnaires médicaux remplis restent avec l’adhérent et son médecin.

## Accès et droits

Cette rubrique est réservée au propriétaire **Leshippocampesdurobec**. Elle vérifie le compte GitHub du destinataire, affiche les accès et invitations existants et permet d’inviter un responsable ou de retirer un accès après confirmation.

Les deux périmètres sont nécessaires pour ouvrir l’interface et correspondent aux permissions **réelles** de GitHub :

- **Site et code** : écriture dans `Leshippocampesdurobec/leshippocampesdurobec.github.io`, y compris les contenus, les fichiers sources et le logiciel d’administration. Réserver cet accès à une personne de confiance, car elle peut modifier le code utilisé par les autres responsables.
- **Dossiers privés** : lecture et écriture dans `Leshippocampesdurobec/Hippocampes-prive`, comprenant tous les adhérents, les documents et leur historique.

Un compte personnel GitHub distingue propriétaire et collaborateurs. Les autorisations GitHub ne fournissent pas de rôle « actualités seulement », de lecture seule du dépôt privé ou de restriction par adhérent. La couche Supabase Auth et le service préparés pour les membres ont un périmètre distinct : événements autorisés et participation personnelle, sans accès d’administration. Ajouter un responsable à chacun des deux dépôts est une opération distincte ; l’interface indique les éventuels résultats partiels.

Aucune invitation n’est envoyée automatiquement lors de la création d’une fiche. Retirer un des deux accès bloque l’administration ; pour révoquer entièrement les droits GitHub d’un ancien administrateur, retirer ses accès aux deux dépôts.

## Actualités et récits à la une

La rubrique **Actualités** distingue les nouvelles publications et les récits historiques mis en avant sur l’accueil. Ces récits sont déjà présents : ils ne correspondent pas à des articles vides à recréer.

Pour une nouvelle actualité, renseigner le titre, la date, le résumé, le texte et une éventuelle photo de couverture. Le texte utilise des paragraphes séparés par une ligne vide. L’aperçu permet de vérifier la présentation avant l’enregistrement.

Les nouvelles actualités sont enregistrées dans `github-pages/content/news/`. Leur nom de fichier sert d’identifiant et reste stable pour préserver les liens publics. Les récits historiques mis en avant sont enregistrés dans `featuredNews`, dans `github-pages/content/site-settings.json`.

## Photos et albums

La rubrique ouvre la galerie **Photos & vidéos** publiée sur `/photos-videos/`. Les filtres par album et par type servent à retrouver les fiches. **Ajouter une vidéo** accepte un lien externe HTTPS (YouTube, Vimeo, MP4/WebM ou autre page), avec une couverture facultative. Le fichier vidéo reste chez son hébergeur. Les titres, légendes, albums et ordre restent modifiables depuis cette interface.


La photothèque présente les images déjà conservées dans le site. Une image peut être choisie pour une actualité ou une publication photo. Pour organiser les nouvelles photos en albums, renseigner un titre, une description, une légende éventuelle et le même nom d’album pour les images d’une même sortie. Le champ d’ordre permet de classer les photos.

Les nouveaux fichiers sont conservés dans `public/images/publications/`. Les formats **JPEG, PNG, WebP et GIF** sont acceptés, avec une limite de **5 Mio par image**. Cloudinary n’est pas nécessaire. Les fiches d’albums sont enregistrées dans `github-pages/content/photos/`.

Les photos historiques, leurs liens et les archives déjà importées restent conservés. Les archives servent de mémoire documentaire ; leur consultation n’implique pas que toutes leurs pages disposent du même formulaire d’édition que les nouvelles publications.

## Agenda et créneaux habituels

Choisir **Public**, **Membres**, **CODIR** ou **Entraînement** avant d’ajouter un événement. Seul Public alimente le site et l’export ICS publics. Les trois autres audiences sont enregistrées dans le dépôt privé et nécessitent le service membre décrit dans le [guide des agendas privés](AGENDAS-PRIVES.md), toujours désactivé dans la configuration livrée. L’agenda Membres est ouvert à tout compte membre actif, lié et non archivé ; CODIR et Entraînement demandent leurs autorisations supplémentaires.


L’agenda permet de créer et modifier les rendez-vous de la saison :

- Le type d’activité détermine la couleur et le filtre du calendrier.
- La date de fin, facultative, désigne le dernier jour inclus d’un événement sur plusieurs jours.
- Les statuts sont **Prévu**, **Confirmé** et **À confirmer**.
- Les heures sont saisies à l’heure de Paris. Laisser vide une heure inconnue ; ne pas inventer d’heure de fin.
- Les dates de l’agenda public doivent se situer dans les limites de la saison ; les agendas privés acceptent aussi les rendez-vous de saisons suivantes.

Les créneaux habituels du mardi et du jeudi restent sans date. Ils donnent une fréquence indicative et ne créent pas automatiquement de séances. Un jour férié est un repère du calendrier ; il ne signifie pas à lui seul que le club est fermé.

Le calendrier public conserve ses vues, ses filtres et ses exports `.ics`. Ces exports sont des imports ponctuels dans les agendas personnels, sans synchronisation automatique des changements ultérieurs.

Dans **Activités → Explorer & partager**, les sorties datées en cours ou à venir reprennent les mêmes événements et identifiants que l’agenda. Les sorties privées de cette page appartiennent à l’audience Membres. Un lien ouvre directement le rendez-vous correspondant dans le calendrier ; aucune copie séparée du planning n’est à tenir à jour.

## Sorties, inscriptions et versements

La rubrique **Sorties et inscriptions** gère les conditions et le suivi des événements datés non fériés, publics ou privés. Les créneaux habituels sans date et les jours fériés n’ouvrent pas d’inscription. Les données sont conservées dans **`club/participation.json`**, dans le dépôt privé, sans copie dans les fichiers publiés sur Pages.

### Ouvrir les inscriptions

1. Créer le rendez-vous dans **Agenda** avec la bonne audience, sa date et son activité. Choisir l’activité **Sortie** pour qu’il apparaisse aussi dans Explorer & partager.
2. Dans **Sorties et inscriptions**, sélectionner l’événement puis ouvrir **Conditions d’inscription**.
3. Renseigner le **tarif total par personne** et l’**acompte** en euros, avec au plus deux décimales. Saisir `0` pour gratuit ou sans acompte. Les champs peuvent rester vides pendant la préparation, mais ils doivent être connus avant l’ouverture ; l’acompte ne peut pas dépasser le tarif total.
4. Cocher l’ouverture et enregistrer. Un événement terminé ou sans date ne peut pas ouvrir de nouvelles inscriptions. Tant que le service membre reste désactivé, cette opération prépare les conditions sans rendre les inscriptions e-mail utilisables.

Après activation du service, le membre confirme lui-même son inscription depuis la fiche du calendrier, les sorties d’Activités ou son espace personnel. Les montants affichés sont transmis avec la demande pour vérifier qu’ils correspondent toujours aux conditions actuelles. Si le tarif a changé, le membre doit relire les nouveaux montants et confirmer à nouveau. Un compte ne peut inscrire ou annuler que sa propre participation.

### Suivre un acompte ou un solde

Les participants apparaissent dans le tableau privé. La recherche porte sur le nom et l’e-mail ; les filtres distinguent les inscrits, les annulations et les soldes attendus ou à préciser. Les coches **Inscrit**, **Acompte reçu** et **Solde réglé** résultent des inscriptions et des montants enregistrés.

Pour un règlement reçu, choisir **Versement**, vérifier le montant proposé puis renseigner l’objet, la date de réception, le mode de règlement et une note facultative. Confirmer seulement un versement effectivement reçu. L’écran calcule le net enregistré et le reste à régler ; un trop-perçu est indiqué. **Le site n’encaisse pas d’argent** et le compte membre ne peut pas marquer un paiement comme reçu.

En cas de réponse GitHub incertaine, utiliser la relecture proposée avant de recréer une demande. La reprise conserve l’identifiant et le contenu du versement pour reconnaître une écriture déjà enregistrée. Un succès ne doit pas être déduit d’un simple clic ou d’une réponse absente.

### Annulations, réinscriptions et corrections

Une annulation conserve le cycle d’inscription, les conditions acceptées et les versements. Une réinscription ouvre un nouveau cycle avec les conditions alors en vigueur ; les anciens versements ne lui sont pas reportés automatiquement. Une modification du tarif de l’événement concerne les nouvelles inscriptions, sans réécrire les montants déjà acceptés.

**Historique** montre les cycles et leurs mouvements. **Corriger ce versement** ajoute une contre-écriture intégrale avec sa date et son motif ; le versement d’origine reste visible. Si le montant était erroné, enregistrer ensuite le versement correct. Cette opération **ne déclenche aucun remboursement bancaire**. Les sommes associées à une annulation restent à examiner par le club.

Conserver les événements qui ont un historique et fermer leurs inscriptions plutôt que les supprimer. Si un événement est retiré par une autre voie, les inscriptions et mouvements restent dans le registre privé. L’historique GitHub conserve également les anciennes versions.

## Présentation, coordonnées, saison et FAQ

La rubrique du club permet de modifier les paragraphes de présentation, les coordonnées, l’adresse, les jours et horaires d’entraînement, la saison et les questions fréquentes. Les champs non modifiés sont conservés.

L’ensemble de ces informations et l’agenda public utilisent `github-pages/content/site-settings.json`. Les mêmes validations s’appliquent dans l’administration et lors de la construction du site.

## Enregistrement et publication

Enregistrer crée un commit GitHub avec les fichiers concernés. Les images et leurs données peuvent être enregistrées ensemble dans un même commit. Le client vérifie les versions des fichiers avant d’écrire : si quelqu’un a modifié le même contenu entre-temps, il signale le conflit et conserve la saisie au lieu d’écraser cette modification.

Pour les contenus publics, **enregistré sur GitHub** et **publié sur le site** correspondent à deux étapes différentes. GitHub Actions construit puis déploie la nouvelle version. Une réussite de l’étape **deploy** confirme sa publication. En cas d’échec, la dernière version correctement déployée reste accessible ; le contenu signalé doit être corrigé avant une nouvelle publication. Les enregistrements privés restent dans le dépôt privé et sont relus après autorisation ; ils ne sont pas déployés sur Pages.

Les changements saisis dans un formulaire mais non enregistrés restent dans l’onglet. Ils ne sont pas des brouillons sauvegardés sur GitHub. Le dépôt du site reste public, même pour les fiches qui ne sont pas affichées dans les pages ; les contenus confidentiels doivent rester dans le dépôt privé.

## Pages CMS reste disponible

L’[éditeur Pages CMS existant](https://app.pagescms.org/leshippocampesdurobec/leshippocampesdurobec.github.io/main/file/site) reste un autre moyen de modifier les mêmes contenus. Il utilise sa propre connexion GitHub et sa configuration `.pages.yml`. Les modifications effectuées dans l’un des éditeurs doivent être rechargées dans l’autre avant de poursuivre sur le même fichier.

## Périmètre et conservation

Les contenus publics et les données privées sont enregistrés dans deux dépôts distincts. Le client privé refuse les lectures et les enregistrements si GitHub ne confirme plus le caractère privé de `Hippocampes-prive`. Le constructeur du site n’inclut aucune fiche adhérent ni pièce jointe privée.

Git conserve les versions antérieures : **archiver n’efface pas définitivement** les données de l’historique. La suppression définitive d’une donnée nécessite une opération distincte sur l’historique, à préparer spécifiquement.

Les inscriptions personnelles et le suivi administratif des acomptes et soldes sont préparés dans cette version. Leur utilisation par les membres reste bloquée tant que le service e-mail n’a pas été déployé, configuré et vérifié. Le suivi manuel ne remplace pas une comptabilité générale et ne fournit ni encaissement en ligne, ni remboursement automatique. Les palanquées et le prêt de matériel ne sont pas intégrés.

Les contrôles locaux et de construction utilisent des données fictives. Ils ne prouvent pas qu’un compte réel, une invitation, un parcours de récupération ou une opération authentifiée dans le service déployé fonctionne. Les prérequis et les essais à réaliser sont décrits dans [AGENDAS-PRIVES.md](AGENDAS-PRIVES.md).

La mise à jour Git du registre privé refuse d’écraser une version concurrente. Elle ne constitue pas une transaction commune aux dépôts public et privé. Cette architecture vise un petit club à faible volume : suivre les quotas GitHub, les conflits et la taille du registre, puis adapter le service si l’usage augmente.

Références officielles : [jetons personnels GitHub](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens), [permissions d’un dépôt personnel](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/repository-access-and-collaboration/permission-levels-for-a-personal-account-repository), [API GitHub depuis le navigateur](https://docs.github.com/en/rest/using-the-rest-api/using-cors-and-jsonp-to-make-cross-origin-requests), [configuration de Pages CMS](https://pagescms.org/docs/configuration/).
