# Agendas Public, Cordir et Entraînement

## État de cette version

Le site propose trois vues et l’administration permet de préparer leurs contenus.
L’agenda **Public** fonctionne sur GitHub Pages comme auparavant. Les 45 entrées
existantes (43 événements datés et 2 créneaux habituels) restent publiques : aucun
événement n’a été reclassé automatiquement à partir de son titre.

Les deux agendas privés sont verrouillés tant que le service de connexion par
adresse e-mail n’est pas activé. La configuration livrée porte `enabled: false`.
Ce réglage est volontaire : la présence d’un formulaire ou d’un filtre ne suffit
pas à protéger des informations privées.

Le code de connexion et du service est prêt pour un projet Supabase appartenant
au club. Aucun projet, compte membre, invitation ou accès par e-mail n’est créé
par cette mise à jour. Le service n’a pas encore été déployé ni vérifié avec un
compte réel.

## Qui peut voir quoi ?

| Espace | Autorisation requise |
| --- | --- |
| Public | Aucune connexion |
| Cordir | Compte e-mail vérifié, lié à une fiche active, autorisation Cordir explicite |
| Entraînement | Compte e-mail vérifié, lié à une fiche active, au moins un diplôme affecté ouvrant cet accès |
| Administration du site | Compte GitHub désigné comme administrateur sur les deux dépôts par le propriétaire |

Un diplôme, une fonction d’encadrant ou l’accès Cordir ne donne **aucun droit
administrateur**. La connexion e-mail préparée ici sert uniquement à consulter
les agendas privés. L’administration conserve sa connexion GitHub et ses
contrôles d’autorisation existants.

Les administrateurs GitHub doivent être autorisés à écrire sur les deux dépôts
du club. Ce sont des personnes de confiance : elles peuvent également modifier
le code du site. Le
propriétaire les désigne et les retire dans **Accès et droits**. La fonction
associative renseignée dans une fiche adhérent n’est pas une autorisation GitHub.

## Où sont conservés les éléments ?

- Le calendrier public reste dans `github-pages/content/site-settings.json`.
- Les événements privés sont dans `club/agenda-events.json`, dans le dépôt
  **privé** `Leshippocampesdurobec/Hippocampes-prive`.
- Les liens de comptes et les droits Cordir sont dans les fiches privées.
- Le droit Entraînement résulte du catalogue privé des diplômes et de leurs
  affectations. Aucun diplôme n’est déduit d’un niveau ancien ou d’une formation.
- Supabase Auth vérifie l’identité. Le service ne copie pas les dossiers adhérents
  dans une base de données Supabase et ne renvoie ni leur liste ni leurs pièces.

L’identifiant utilisateur Supabase (UUID) relie un compte à une seule fiche.
Le rapprochement n’utilise pas une simple adresse saisie dans un formulaire.
Une fiche archivée, désactivée ou non liée n’ouvre aucun agenda privé.

## Préparer les droits dans l’administration

Dans **Adhérents**, ouvrir la fiche concernée et renseigner l’identifiant du
compte vérifié. Activer son accès aux agendas, puis cocher Cordir si nécessaire.
Ces opérations préparent des droits : elles ne créent pas un compte et
n’envoient aucun mail.

Dans **Diplômes**, créer les diplômes réels du club. Pour un diplôme donnant
accès aux entraîneurs, cocher **Permet l’accès à l’agenda Entraînement**, puis
l’affecter aux adhérents concernés. Plusieurs diplômes peuvent être affectés à
une même personne. Le retrait du dernier diplôme ouvrant ce droit le retire.

Dans **Agenda**, choisir Public, Cordir ou Entraînement avant de créer un
événement. Les deux derniers sont enregistrés exclusivement dans le dépôt privé.
Ils ne sont jamais ajoutés au flux public ni à l’export ICS public.

## Activer le service du club

Cette étape requiert un projet Supabase distinct, administré par le club, et
l’intervention de son propriétaire pour les identifiants et les autorisations.
Les secrets ne doivent jamais être ajoutés au dépôt public, à une conversation,
à une capture ou à un e-mail.

1. Créer ou choisir le projet Supabase du club. Configurer l’authentification par
   adresse e-mail et mot de passe, avec vérification de l’adresse. Désactiver les
   inscriptions libres si seuls des comptes invités sont souhaités.
2. Configurer un expéditeur et un **SMTP adapté à la production** pour les
   invitations, confirmations et réinitialisations. Le service mail de test par
   défaut de Supabase a des restrictions et ne constitue pas un envoi prêt pour
   les adhérents. Vérifier également les URL autorisées de retour et les pages
   nécessaires à l’activation ou à la récupération du compte ; ces parcours
   complets ne sont pas fournis par cette seule fonction de lecture.
3. Créer un jeton GitHub de service limité au dépôt **Hippocampes-prive**, avec
   **Contents: Read-only** et les métadonnées nécessaires. Il ne doit pas pouvoir
   modifier le dépôt. Conserver ce jeton uniquement dans les secrets Supabase.
4. Renseigner les variables du service : `CLUB_GITHUB_READ_TOKEN` pour ce jeton,
   `CALENDAR_SUPABASE_PUBLIC_KEY` pour la clé publique du projet.
   `SUPABASE_URL` est fourni par l’environnement Supabase.
5. Déployer la fonction `member-agenda` depuis ce dépôt avec l’outil officiel
   Supabase. Conserver la vérification des JWT indiquée dans
   `supabase/config.toml` et vérifier la compatibilité du projet et de ses clés.
   Le service vérifie aussi le jeton auprès de `/auth/v1/user` à chaque requête.
6. Créer les comptes e-mail réels par le parcours d’invitation choisi, puis
   vérifier l’adresse et l’identifiant UUID avant de les associer aux fiches.
   Ne pas envoyer de mot de passe commun ni le jeton GitHub aux membres.
7. Vérifier les cas d’accès ci-dessous avec des comptes de test dédiés.
8. Seulement après ces vérifications, renseigner l’URL du projet et sa **clé
   publique** dans `github-pages/member-calendar.config.json`, passer `enabled`
   à `true` puis publier sur GitHub Pages.

La configuration publique refuse les champs supplémentaires et les clés
secrètes. Elle n’accepte qu’une clé publiable ou une ancienne clé `anon`, jamais
une clé `service_role`. Le dossier `supabase/` ne fait pas partie du site publié.

## Vérifications avant l’ouverture aux membres

Les tests locaux utilisent exclusivement des données fictives. Ils vérifient
les refus sans connexion, l’adresse non vérifiée, une fiche absente ou archivée,
les deux droits indépendants, les changements de diplôme et les exports privés.
Ils ne remplacent pas un essai du service effectivement déployé.

Sur le projet réel, vérifier :

- un visiteur et un membre sans droit ne reçoivent aucun événement privé ;
- le compte Cordir voit uniquement Cordir ;
- le compte entraîneur voit Entraînement grâce à son diplôme ;
- le retrait du diplôme ou de Cordir prend effet à la prochaine requête ;
- l’archivage ou la désactivation bloque les deux agendas ;
- la déconnexion efface les événements et les jetons de l’onglet ;
- le formulaire de connexion e-mail ne donne pas accès à `/admin/` ;
- les invitations et les parcours de récupération arrivent à la bonne adresse.

Le serveur relit les droits à chaque requête et avant un export. L’interface
rafraîchit les accès au retour sur l’onglet et périodiquement. Comme pour tout
export, un fichier ICS déjà téléchargé ou une copie déjà faite ne peut pas être
retiré de l’appareil de son destinataire.

## Maintenance

Le jeton de lecture GitHub doit être renouvelé avant son expiration. Un service
mal configuré, un dépôt devenu public, une panne ou un changement concurrent des
registres bloque l’accès, sans basculer vers une copie publique.

Pour suspendre l’ouverture aux membres, remettre `enabled: false` puis publier.
Pour révoquer réellement un accès, modifier la fiche ou le diplôme dans le dépôt
privé, ou désactiver le compte Auth : un réglage d’interface seul ne révoque pas
un compte côté serveur.

Documentation officielle : [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages),
[authentification des fonctions Supabase](https://supabase.com/docs/guides/functions/auth),
[SMTP personnalisé](https://supabase.com/docs/guides/auth/auth-smtp),
[clés Supabase](https://supabase.com/docs/guides/api/api-keys).
