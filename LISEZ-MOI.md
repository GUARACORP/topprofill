# Guarani · Top Profils v6

## Mise en ligne (Render)
1. Remplacez les fichiers de votre dépôt par ceux de cette archive. **Gardez votre `public/logo-guarani.png`** (il n'est pas dans l'archive).
2. Vos variables actuelles (`DATABASE_URL`, `APP_PASSWORD`, `APP_SECRET`, `ADMIN_EMAIL`) ne changent pas.
3. Avant de déployer, faites un « Export JSON » depuis l'ancien site, par sécurité.
4. Déployez. Les comptes et les fiches existants sont repris. Chacun devra se reconnecter une fois.

## Activer l'IA
1. Créez une clé sur https://platform.claude.com (facturée à l'usage, séparément d'un abonnement Claude).
2. Dans Render, ajoutez la variable `ANTHROPIC_API_KEY`, puis redéployez.
3. Options : `ANTHROPIC_MODEL` (défaut `claude-opus-5-6` ; `claude-sonnet-5-6` coûte deux fois moins cher),
   `ANTHROPIC_EFFORT` (`low`, `medium`, `high`).

Sans clé, l'analyse des préquals et le matching fonctionnent avec des règles locales.
Si vous utilisiez `OPENAI_API_KEY`, elle reste prise en charge (la clé Claude est prioritaire).

## Données personnelles
Avec l'IA active, le texte complet des préqualifications (dont le nom) est envoyé au fournisseur.
Pour le matching, ni le nom ni l'appréciation RH ne sont transmis.
Pensez à l'indiquer dans votre registre RGPD et à l'information des candidats.

## Vérifier
`npm install && npm test`
