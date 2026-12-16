# Espace membre, agendas et inscriptions

## État réel de cette version

La publication GitHub Pages fournit les écrans de l’espace membre, les quatre
vues d’agenda et la préparation des inscriptions. L’agenda **Public** fonctionne
comme auparavant. Les 45 entrées existantes, dont 43 événements datés et deux
créneaux habituels, restent publiques : aucun titre n’a servi à reclasser un
événement automatiquement.

**Le service membre n’est pas déployé.** La configuration réelle
`github-pages/member-calendar.config.json` conserve **`enabled: false`**. Les
agendas privés et les inscriptions par e-mail ne sont donc pas opérationnels.
Le site affiche leur état d’activation au lieu de simuler une connexion ou une
inscription réussie.

Le code est préparé pour un projet Supabase appartenant au club. Aucun compte
réel, aucune invitation et aucun envoi SMTP ne sont créés par la publication du
site. Les écrans d’invitation, de choix du mot de passe et de récupération sont
préparés. Ils doivent être reliés au projet réel et à son expéditeur, puis testés
avant l’ouverture. Les contrôles locaux sur des données fictives ne remplacent
pas ces vérifications.

## Trois profils, quatre audiences d’agenda

| Profil | Identité et périmètre |
| --- | --- |
| Public | Sans compte : pages et événements publics. |
| Membre | Compte par e-mail vérifié, lié à une fiche active et non archivée : espace personnel, événements autorisés et gestion de sa propre participation. |
| Administrateur | Compte GitHub autorisé en écriture sur les deux dépôts : contenus publics, adhérents, documents, inscriptions et versements. |

La connexion e-mail n’ouvre jamais `/admin/`. Un diplôme, une fonction
associative ou une autorisation CODIR ne donne aucun droit administrateur.
L’administration conserve sa connexion GitHub ; les personnes désignées peuvent
également modifier le code du site et doivent être choisies en conséquence.

| Audience d’agenda | Consultation |
| --- | --- |
| Public | Tous les visiteurs, sans connexion. |
| Membres | Tout compte membre vérifié, lié, activé et non archivé. |
| CODIR | Même accès membre, avec autorisation CODIR explicite. |
| Entraînement | Même accès membre, avec au moins un diplôme affecté ouvrant cet accès. |

CODIR et Entraînement sont des permissions supplémentaires du profil Membre.
Elles sont indépendantes : l’une n’attribue pas automatiquement l’autre. Les
identifiants techniques `cordir` et `calendarCordir` restent compatibles avec les
registres existants ; le libellé visible est **CODIR**.

## Navigation, sorties et participation personnelle

La page **Espace membre**, à `/membres/`, regroupe la connexion et les inscriptions
de la personne connectée. La session reste en mémoire pendant la navigation
interne dans l’onglet ; un rechargement ou une déconnexion l’efface. Aucun jeton,
registre de participants ou résultat d’inscription n’est stocké dans
`localStorage` ou `sessionStorage`.

Dans **Activités → Explorer & partager**, les sorties publiques et les sorties
privées de l’audience Membres sont sélectionnées dans les mêmes agendas :
activité `sortie`, date renseignée, événement en cours ou à venir. Les liens vers
`/agenda/?scope=members&event=…&month=…` ouvrent les mêmes identifiants ; il n’y a
pas de copie de planning à synchroniser. La fiche du calendrier propose aussi
la participation aux autres événements datés non fériés lorsque le club en
ouvre les inscriptions.

Après activation, le membre peut consulter les conditions, confirmer sa propre
inscription et annuler sa participation tant que l’événement reste accessible
et en cours ou à venir. Il retrouve son statut, les tarifs acceptés, les montants
reçus enregistrés par le club et le solde de son inscription. Il ne voit ni la
liste des autres participants, ni leurs coordonnées, ni leurs paiements.

## Conservation des données

| Élément | Emplacement |
| --- | --- |
| Événements publics | `github-pages/content/site-settings.json`, dépôt public. |
| Événements Membres, CODIR et Entraînement | `club/agenda-events.json`, dépôt privé. |
| Fiches, liens de comptes, diplômes et droits | Registres du dépôt privé `Leshippocampesdurobec/Hippocampes-prive`. |
| Conditions, cycles d’inscription et mouvements financiers | `club/participation.json`, même dépôt privé. |
| Identité de connexion | Supabase Auth ; aucun dossier adhérent ni registre de participation n’est copié dans une base applicative Supabase. |

L’UUID fourni par Supabase Auth relie le compte à une seule fiche privée. Une
adresse saisie dans un formulaire, un rôle descriptif ou les métadonnées libres
d’un compte ne suffisent pas à obtenir des droits. Le serveur vérifie l’identité
et l’adresse confirmée, puis relit la fiche et ses autorisations sur GitHub.
Une fiche absente, archivée, désactivée ou non liée n’ouvre pas l’espace membre.

Le navigateur d’un membre ne reçoit que les événements autorisés et son propre
suivi. Il n’obtient aucun accès GitHub au dépôt privé. Les documents nominatifs
restent réservés à l’administration ; l’association d’un compte membre ne leur
crée pas de partage automatique.

## Préparer les droits et les conditions

Dans la fiche d’un adhérent, **Autorisations du membre** permet de préparer
**Autoriser l’espace membre, les sorties et les inscriptions** ainsi que CODIR
pour les personnes concernées. Ces choix peuvent être enregistrés avant la
création du compte. Dans **Association du compte de connexion**, renseigner
ensuite l’UUID fourni par Supabase pour la bonne personne. Ces réglages ne
créent pas le compte et n’envoient aucun mail.

Dans **Diplômes**, créer les diplômes réels, cocher ceux qui permettent l’accès
à l’agenda Entraînement et les affecter aux bonnes fiches. Plusieurs diplômes
peuvent être affectés. Retirer le dernier diplôme ouvrant cet accès retire le
droit Entraînement ; aucune habilitation n’est déduite d’un ancien code importé.

Dans **Agenda**, choisir Public, Membres, CODIR ou Entraînement avant de créer le
rendez-vous. Les trois dernières audiences ne sont jamais ajoutées au flux
public ni à l’export ICS public.

Dans **Sorties et inscriptions**, sélectionner un événement daté non férié et
renseigner ses conditions. Le **tarif total** et l’**acompte** sont obligatoires
avant l’ouverture. `0` signifie gratuit ou sans acompte ; un champ vide signifie
encore inconnu et ne permet pas l’ouverture. L’acompte ne peut pas dépasser le
tarif total. Les conditions peuvent être préparées à l’avance, mais elles ne
rendent pas le service e-mail actif.

Les montants acceptés sont conservés dans le cycle d’inscription. Un changement
de tarif concerne les nouvelles inscriptions. Une annulation conserve le cycle
et ses versements ; une réinscription crée un nouveau cycle, sans report
automatique des anciens paiements. Le détail du suivi administratif figure dans
[ADMINISTRATION.md](ADMINISTRATION.md).

## Fonctionnement du service

La fonction `member-agenda` vérifie le jeton auprès de Supabase Auth à chaque
requête. Elle relit ensuite les registres et permissions nécessaires sur GitHub,
avec des réponses privées sans cache. La liste des adhérents n’est pas envoyée
au navigateur du membre.

| Requête | Résultat ou action autorisée |
| --- | --- |
| `GET /session` | Autorisations du compte membre vérifié et nom d’affichage personnel. |
| `GET /events?scope=…` | Événements de l’audience demandée et autorisée. |
| `GET /export?scope=…` | Export ICS privé après nouvelle vérification des droits. |
| `GET /participation?eventKey=…` | Conditions et situation personnelle pour cet événement. |
| `GET /my-participations` | Inscriptions de la seule personne connectée. |
| `POST /register` | Inscription personnelle avec `eventKey`, `requestId` et `expectedTerms`. |
| `POST /cancel` | Annulation de sa propre inscription, identifiée par événement, inscription et cycle, avec `requestId`. |

`expectedTerms` contient le tarif total et l’acompte montrés au membre. Si ces
montants ont changé, le serveur refuse la demande et impose une relecture avant
une nouvelle confirmation. Les identifiants de demande permettent de reconnaître
une nouvelle tentative de la même opération après une réponse perdue.

Il n’existe **aucun endpoint membre pour enregistrer un paiement**, modifier un
tarif ou agir pour un autre adhérent. Les versements reçus sont saisis par les
administrateurs GitHub. Une correction ajoute une contre-écriture et conserve
l’original ; elle n’initie ni prélèvement ni remboursement bancaire.

Les écritures du service ciblent uniquement `club/participation.json`. Elles
créent un commit à partir de la version privée vérifiée et mettent à jour la
branche sans forçage : une modification concurrente ne doit pas être écrasée.
Ce contrôle Git de comparaison puis mise à jour (**CAS**) protège le dépôt privé.
**Il ne constitue pas une transaction atomique entre les dépôts public et privé.**
Un événement public peut évoluer séparément ; conserver les événements qui ont
un historique et fermer leurs inscriptions plutôt que les retirer.

## Activer le service du club

L’ouverture nécessite un projet Supabase administré par le club. Les étapes
suivantes restent à réaliser et à vérifier ; elles ne sont pas exécutées par la
publication GitHub Pages.

1. Créer ou choisir un projet appartenant au club. Activer l’authentification
   par e-mail et mot de passe, conserver la confirmation d’adresse et désactiver
   les inscriptions libres : la première ouverture se fait sur invitation.
2. Configurer l’expéditeur SMTP autorisé par le club. L’expéditeur Supabase par
   défaut est limité aux adresses de l’équipe du projet ; il ne permet pas
   d’inviter les adhérents ordinaires. Ne pas les ajouter à l’équipe technique
   du projet pour contourner cette limite. Dans les réglages Auth, renseigner
   **Site URL** : `https://leshippocampesdurobec.github.io/` et autoriser exactement
   **Redirect URL** : `https://leshippocampesdurobec.github.io/membres/`.
   Installer les deux modèles décrits dans la section suivante.
3. Créer un jeton GitHub de lecture limité à **Hippocampes-prive**, avec
   **Contents: Read-only** et les métadonnées nécessaires. Créer séparément un
   jeton de service d’écriture limité au **même dépôt privé**, avec
   **Contents: Read and write**. Aucun des deux ne doit permettre de modifier le
   dépôt public ni gérer les invitations GitHub. Ne pas réutiliser le jeton
   personnel d’un administrateur du site.
4. Conserver les jetons uniquement dans les secrets du projet serveur, puis
   renseigner les variables décrites ci-dessous. Le droit GitHub d’écriture
   couvre le dépôt privé ; la limitation au fichier de participation est imposée
   par le code du service, pas par une permission GitHub limitée à ce fichier.
5. Déployer la fonction `member-agenda` avec l’outil officiel Supabase et la
   configuration de `supabase/config.toml`, avec **`verify_jwt = true`**. Vérifier
   les refus d’accès anonyme, de jeton invalide et de compte non lié. Le contrôle
   auprès de `/auth/v1/user` dans le service reste nécessaire à chaque requête.
6. Préparer un compte pilote autorisé, puis vérifier l’adresse et l’UUID avant
   d’associer ce compte à sa fiche et d’autoriser l’espace membre. Les membres
   ne reçoivent jamais les jetons GitHub du service.
7. Après validation du service et de l’expéditeur, renseigner l’URL Supabase et
   sa **clé publique** dans `github-pages/member-calendar.config.json`, passer
   `enabled` à `true` puis publier sur GitHub Pages. Aucun compte non lié ne
   reçoit de droits du fait de cette activation.
8. Avec le compte pilote, tester la réception de l’invitation, le mot de passe,
   la connexion, les droits et la récupération, ainsi que les opérations de
   participation ci-dessous. Inviter ensuite les adhérents autorisés par le club.

| Variable serveur | Usage |
| --- | --- |
| `SUPABASE_URL` | URL du projet, fournie par l’environnement Supabase. |
| `CALENDAR_SUPABASE_PUBLIC_KEY` | Clé publiable du même projet pour la vérification Auth. |
| `CLUB_GITHUB_READ_TOKEN` | Secret de lecture des registres privés. |
| `CLUB_GITHUB_WRITE_TOKEN` | Secret distinct permettant les inscriptions et annulations dans le dépôt privé. |

La configuration publique n’accepte que l’URL du projet, la clé publiable ou
l’ancienne clé `anon`, et l’état d’activation prévu. Elle refuse les clés
`service_role` et les champs secrets supplémentaires. Aucun jeton GitHub, mot de
passe ou secret Supabase ne doit entrer dans Pages. Le dossier `supabase/` ne
fait pas partie des fichiers du site publié.

## Invitation et mot de passe

Les modèles prêts à copier dans **Authentication → Email Templates** sont :

| Type du modèle Supabase | Fichier du dépôt | Objet suggéré |
| --- | --- | --- |
| Invite user | `supabase/email-templates/invite.html` | Votre espace membre — Les Hippocampes du Robec |
| Reset password | `supabase/email-templates/recovery.html` | Votre nouveau mot de passe — Les Hippocampes du Robec |

Ces modèles utilisent `{{ .TokenHash }}` dans le fragment du lien, après `#`,
vers l’URL fixe du club. Ils ne suivent pas une redirection fournie par le
destinataire. Désactiver la réécriture et le suivi des liens chez l’expéditeur
si ceux-ci altèrent les liens d’authentification. Aucun mot de passe ni jeton de
service n’entre dans les modèles.

Pour la première ouverture, un responsable utilise **Authentication → Users →
Send invitation** dans le projet Supabase du club. Il vérifie l’adresse du
destinataire, récupère l’UUID du compte créé et l’associe à la bonne fiche dans
l’administration GitHub. Le bouton d’envoi d’invitation n’est pas encore intégré
à l’administration du site ; il n’existe pas d’association automatique à partir
d’une adresse e-mail saisie.

Le lien reçu ouvre `/membres/`. Le site retire immédiatement les paramètres
d’authentification de l’URL, puis attend un clic sur **Continuer** avant de
vérifier le lien auprès de Supabase. L’adhérent choisit et confirme un mot de
passe d’au moins 12 caractères. Après confirmation réelle du changement,
la session temporaire est purgée et l’adhérent revient à la connexion normale.
Cette session de choix du mot de passe n’accorde aucune autorisation du club.
Le choix du mot de passe peut donc être terminé même si l’association à la fiche
reste à faire ; l’accès aux agendas reste refusé jusqu’à cette association.

Le lien **Mot de passe oublié** appelle réellement la récupération Supabase et
affiche un message neutre, sans révéler si l’adresse correspond à un compte.
Le retour de récupération utilise le même écran. Les liens expirés, déjà utilisés,
incomplets ou d’un type non prévu ne donnent jamais accès à un formulaire de
changement authentifié. Le flux PKCE `code` n’est pas utilisé par cette version ;
les modèles ci-dessus constituent le parcours prévu. Les retours de session
dans le fragment d’un lien Supabase classique sont également vérifiés auprès du
service avant de permettre un changement de mot de passe.

Les jetons restent uniquement en mémoire pendant l’opération. Recharger l’écran
après nettoyage de l’URL efface ce parcours : rouvrir le lien s’il n’a pas encore
été utilisé, ou demander une nouvelle récupération. Aucun jeton n’est placé
dans `localStorage`, `sessionStorage` ou les états de navigation du site.

## Vérifications avant l’ouverture aux membres

Les tests locaux utilisent des comptes et registres fictifs. Sur le projet réel,
vérifier notamment :

- un visiteur anonyme ne reçoit aucun événement ou registre privé ;
- le compte membre de base voit Public et Membres, sans CODIR ni Entraînement ;
- l’autorisation CODIR et les diplômes ouvrent uniquement les audiences prévues ;
- le retrait des droits, l’archivage ou la désactivation sont appliqués à la
  prochaine requête et avant un export ;
- chaque compte ne peut lire, inscrire ou annuler que sa propre participation ;
- un tarif inconnu bloque l’ouverture ; un tarif modifié impose une nouvelle
  confirmation des montants affichés ;
- l’inscription, l’annulation, la réinscription et la répétition d’une demande
  après une réponse perdue conservent un historique cohérent, sans doublon ;
- deux écritures concurrentes ne remplacent pas silencieusement le registre ;
- les versements et corrections administratifs restent privés, et leur lecture
  par un membre se limite à son propre suivi ;
- la déconnexion efface les données privées et les jetons de l’onglet ;
- le compte e-mail ne donne aucun accès à `/admin/` ;
- les invitations, confirmations et récupérations arrivent et fonctionnent pour
  les comptes réellement utilisés.

L’interface vérifie les accès au retour sur l’onglet, à l’action de l’utilisateur
et périodiquement, avec un intervalle d’au moins 120 secondes lorsque l’onglet
est visible. Les actions et les exports déclenchent une vérification serveur.
Un fichier ICS déjà téléchargé ou une copie déjà faite ne peut pas être retiré
de l’appareil de son destinataire.

## Maintenance et limites

Cette architecture vise un **petit club à faible volume**. Chaque opération peut
nécessiter plusieurs lectures GitHub et une écriture ajoute un commit. Suivre
les quotas, les erreurs, les conflits et la taille du registre ; ne pas augmenter
la fréquence de rafraîchissement pour contourner une attente. Le registre de
participation possède aussi des limites de taille et de nombre d’entrées dans
le code. Une hausse importante de l’usage demandera une architecture adaptée.

Renouveler les deux jetons de service avant leur expiration et surveiller leurs
autorisations. Un dépôt privé devenu public, une configuration absente, une
panne ou une version concurrente non vérifiée bloque l’opération sans publier
une copie des données. Supabase n’est pas une seconde base de dossiers adhérents.

Pour masquer les fonctions membres du site, remettre `enabled: false` puis
publier. Ce réglage d’interface **ne révoque pas un compte côté serveur**. Pour
retirer réellement un accès, modifier la fiche ou ses diplômes dans le dépôt
privé, désactiver le compte Auth, ou suspendre le service selon le périmètre voulu.
Git conserve les anciennes versions : archiver une fiche ou annuler une
inscription ne purge pas son historique.

Documentation officielle : [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages),
[authentification des fonctions Supabase](https://supabase.com/docs/guides/functions/auth),
[SMTP personnalisé](https://supabase.com/docs/guides/auth/auth-smtp),
[modèles d’e-mail](https://supabase.com/docs/guides/auth/auth-email-templates),
[comptes et invitations](https://supabase.com/docs/guides/auth/users),
[URL de retour](https://supabase.com/docs/guides/auth/redirect-urls),
[clés Supabase](https://supabase.com/docs/guides/api/api-keys),
[limites de l’API GitHub](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api).
