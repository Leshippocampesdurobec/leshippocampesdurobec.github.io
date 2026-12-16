# Changement de l’adresse du site du club

## Cible préparée

Le compte et le dépôt existants sont renommés. Le contenu, les fichiers et l’historique Git sont conservés.

| Élément | Avant | Après |
| --- | --- | --- |
| Compte propriétaire | `Durstyone` | `Leshippocampesdurobec` |
| Dépôt public | `Durstyone/Hippocampes` | `Leshippocampesdurobec/leshippocampesdurobec.github.io` |
| Adresse publique | `https://durstyone.github.io/Hippocampes/` | `https://leshippocampesdurobec.github.io/` |
| Administration | `https://durstyone.github.io/Hippocampes/admin/` | `https://leshippocampesdurobec.github.io/admin/` |
| Dépôt privé | `Durstyone/Hippocampes-prive` | `Leshippocampesdurobec/Hippocampes-prive` |

Le nom du compte doit être disponible. Pour obtenir l’adresse sans `/Hippocampes/`, GitHub exige le nom de dépôt `leshippocampesdurobec.github.io`. Ce nom en `.github.io` est l’adresse fournie par GitHub Pages : le champ **Custom domain** reste vide.

## Ordre des opérations

1. Préparer et vérifier ensemble les changements de configuration, des trois clients d’administration, des liens et des contrôles. Les clients refusent les redirections d’API : leur destination doit correspondre au nouveau propriétaire.
2. Se connecter au compte du club `Durstyone`, puis ouvrir **Settings → Account → Change username**. Vérifier la disponibilité de `Leshippocampesdurobec` et lire les conséquences affichées par GitHub avant de valider le renommage. Ce changement concerne le compte entier, dont son dépôt privé.
3. Dans les paramètres du dépôt public existant **Hippocampes**, remplacer **Repository name** par `leshippocampesdurobec.github.io`. Le dépôt privé conserve son nom **Hippocampes-prive** et sa visibilité privée.
4. Appliquer la version préparée sur la branche **main** du dépôt renommé. Conserver **Settings → Pages → Source : GitHub Actions**. Le workflow de cette version n’autorise la construction et le déploiement que dans le dépôt cible.
5. Lancer **Actions → Publier le site du club sur GitHub Pages → Run workflow** si aucun déploiement n’est parti après les renommages. Vérifier que le travail **deploy** réussit.
6. Vérifier l’accueil, une page d’archive, l’agenda, les documents, les images et le retour depuis `/admin/`. Vérifier ensuite les autorisations GitHub sur le dépôt public renommé et le dépôt privé.
7. Contrôler l’accès de Pages CMS au dépôt renommé. Mettre à jour les liens diffusés par le club ainsi que les éventuels clones locaux.

Les redirections des dépôts GitHub ne garantissent pas la redirection de l’ancien site GitHub Pages. Prévenir les utilisateurs du changement d’adresse après vérification du nouveau site.

## Validation locale

Avec les dépendances du `package-lock.json` installées :

```sh
npm run typecheck
node scripts/test-github-admin.mjs
node scripts/test-github-private-club.mjs
node scripts/test-github-club-access.mjs
npm run build
npm run check
```

La configuration cible utilise `basePath: "/"`, `siteUrl: "https://leshippocampesdurobec.github.io/"` et `domain: ""`. Le workflow reprend l’URL effective de GitHub Pages pour le sitemap et les métadonnées.

## Sources GitHub

- [Changer le nom d’utilisateur](https://docs.github.com/en/account-and-profile/how-tos/account-management/changing-your-username)
- [Conséquences du changement de nom](https://docs.github.com/en/account-and-profile/concepts/username-changes)
- [Sites de compte et sites de projet](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)
- [Renommer un dépôt](https://docs.github.com/en/repositories/creating-and-managing-repositories/renaming-a-repository)
