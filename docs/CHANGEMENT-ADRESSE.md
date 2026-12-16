# Changement de l’adresse du site du club

## Migration réalisée le 16 décembre 2026

Le compte et le dépôt existants ont été renommés. Le contenu, les fichiers et l’historique Git sont conservés. Le [site à sa nouvelle adresse](https://leshippocampesdurobec.github.io/) est actif depuis le **16 décembre 2026**.

La [PR nº 6](https://github.com/Leshippocampesdurobec/leshippocampesdurobec.github.io/pull/6) a été fusionnée au commit `b00cc732532c205b7717880d0373ead0e980fd1a`. Le [déploiement GitHub Pages associé](https://github.com/Leshippocampesdurobec/leshippocampesdurobec.github.io/actions/runs/49834195833) a réussi. L’accueil et l’écran d’accès protégé de l’administration ont été vérifiés en ligne ; cette vérification ne constitue pas un essai d’enregistrement authentifié dans les formulaires privés.

| Élément | Avant | Après |
| --- | --- | --- |
| Compte propriétaire | `Durstyone` | `Leshippocampesdurobec` |
| Dépôt public | `Durstyone/Hippocampes` | `Leshippocampesdurobec/leshippocampesdurobec.github.io` |
| Adresse publique | `https://durstyone.github.io/Hippocampes/` | `https://leshippocampesdurobec.github.io/` |
| Administration | `https://durstyone.github.io/Hippocampes/admin/` | `https://leshippocampesdurobec.github.io/admin/` |
| Dépôt privé | `Durstyone/Hippocampes-prive` | `Leshippocampesdurobec/Hippocampes-prive` |

Le dépôt public a été renommé `leshippocampesdurobec.github.io` pour publier à la racine, sans `/Hippocampes/`. Ce nom en `.github.io` est l’adresse fournie par GitHub Pages : le champ **Custom domain** reste vide.

## Opérations réalisées

1. La configuration, les trois clients d’administration, les liens et les contrôles ont été adaptés à la nouvelle adresse. Les clients refusent toujours les redirections d’API et ciblent le nouveau propriétaire.
2. Le compte du club **Durstyone** a été renommé **Leshippocampesdurobec**. Ce changement concerne le compte entier, dont son dépôt privé.
3. Le dépôt public existant **Hippocampes** a été renommé **leshippocampesdurobec.github.io**. Le dépôt privé conserve son nom **Hippocampes-prive** et sa visibilité privée.
4. La version a été fusionnée sur **main** puis publiée avec **GitHub Actions**. Le workflow n’autorise la construction et le déploiement que dans le dépôt du club renommé.
5. La réussite du déploiement, l’accueil et l’écran d’accès protégé de `/admin/` ont été contrôlés à la nouvelle adresse.

## Utilisation après la migration

- Mettre à jour les liens diffusés par le club et les éventuels clones locaux. Les redirections des dépôts GitHub ne garantissent pas la redirection de l’ancien site GitHub Pages.
- Utiliser l’[administration intégrée](https://leshippocampesdurobec.github.io/admin/) pour la gestion courante avec les accès GitHub autorisés.
- Pages CMS reste configuré, mais son autorisation sur le dépôt renommé n’a pas été recontrôlée. La vérifier lors de sa prochaine utilisation.

## Validation locale des prochaines évolutions

Avec les dépendances du `package-lock.json` installées :

```sh
npm run typecheck
node scripts/test-github-admin.mjs
node scripts/test-github-private-club.mjs
node scripts/test-github-club-access.mjs
npm run build
npm run check
```

La configuration active utilise `basePath: "/"`, `siteUrl: "https://leshippocampesdurobec.github.io/"` et `domain: ""`. Le workflow reprend l’URL effective de GitHub Pages pour le sitemap et les métadonnées.

## Sources GitHub

- [Changer le nom d’utilisateur](https://docs.github.com/en/account-and-profile/how-tos/account-management/changing-your-username)
- [Conséquences du changement de nom](https://docs.github.com/en/account-and-profile/concepts/username-changes)
- [Sites de compte et sites de projet](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)
- [Renommer un dépôt](https://docs.github.com/en/repositories/creating-and-managing-repositories/renaming-a-repository)
