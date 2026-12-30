# chatipro 🔌

API REST **non officielle** pour [chati.pro](https://chati.pro/) — un wrapper autour
des endpoints internes du site (`/v1/chat/completions`, `/v1/images/generations`),
prêt pour **Vercel**.

Le site fonctionne sans clé API : cette API le relaie donc tel quel, avec les
7 modèles disponibles dans l'interface et la génération/édition d'images.

## Endpoints

| Méthode | Route | Description |
|---|---|---|
| GET/POST | `/api/chat` | Chat texte (7 modèles) |
| GET | `/api/models` | Liste des modèles disponibles |
| GET/POST | `/api/image` | Génération d'image à partir d'un prompt |
| GET/POST | `/api/image/edit` | Image-to-image (modification à partir d'une image) |
| GET | `/api/aichatpro/models` | Catalogue de modèles **scrapé** depuis ai-chatpro.com |
| GET/POST | `/api/aichatpro/image` | Image create/edit via ai-chatpro.com |
| GET/POST | `/api/aichatpro/image/edit` | Image-to-image via ai-chatpro.com |
| GET/POST | `/api/picyep/image` | Génération / modification d'image via picyep.com (anonyme) |
| GET/POST | `/api/picyep/image/edit` | Modification image (image-to-image) via picyep.com |
| GET | `/api/picyep/status` | État du pool d'identités PicYep (rotation/quota) |

> ⚠️ **Trois backends distincts.** Les routes `/api/*` (sans préfixe) parlent à **chati.pro**.
> Les routes `/api/aichatpro/*` parlent à **ai-chatpro.com**.
> Les routes `/api/picyep/*` parlent à **picyep.com** — deux modules indépendants
> (ai-chatpro.com + picyep.com) qui n'altèrent aucune logique existante.

---

## 💬 Chat

```
GET /api/chat?prompt=bonjour&model=gpt-6-luna&uid=123
```

### Paramètres

| Paramètre | Obligatoire | Description |
|---|---|---|
| `prompt` | ✅ | Le message de l'utilisateur |
| `model` | ❌ | Modèle (id, nom affiché, numéro ou alias). Défaut : `gpt-6-luna` |
| `uid` | ❌ | Identifiant du client (échoé dans la réponse) |
| `stream` | ❌ | `true` pour du streaming SSE, sinon JSON |
| `system` | ❌ | Prompt système optionnel |
| `temperature` | ❌ | 0–2 (défaut 0.7) |

```bash
# JSON simple
curl "https://<votre-deploy>.vercel.app/api/chat?prompt=bonjour&uid=123"

# Streaming SSE
curl -N "https://<votre-deploy>.vercel.app/api/chat?prompt=raconte%20une%20blague&stream=true"
```

---

## 🎨 Génération d'image

```
GET /api/image?prompt=un%20chat%20orange%20qui%20joue%20au%20football
POST /api/image  { "prompt": "coucher de soleil sur Madagascar" }
```

Réponse : `{ prompt, mode: "create", image: { mime_type, data (base64) }, dataUrl }`

---

## 🖼️ Image-to-image (modification)

```
GET /api/image/edit?prompt=transforme%20en%20dessin%20animé&image=<URL|dataURL|base64>
POST /api/image/edit  { "prompt": "...", "image": "data:image/jpeg;base64,..." }
```

Le paramètre `image` accepte trois formats :
- **data URL** : `data:image/jpeg;base64,xxxx`
- **URL http(s)** : `https://...` (téléchargée côté serveur, max 5 Mo)
- **base64 brut** (avec `mime_type`, défaut `image/jpeg`)

Réponse : `{ prompt, mode: "edit", image: { mime_type, data (base64) }, dataUrl }`

---

## 🖼️ ai-chatpro.com — scraping + image-to-image

Module **indépendant** (aucune logique existante modifiée). Il scrape le catalogue de
modèles exposé par `https://ai-chatpro.com/<locale>/chat` et relaie les appels
image (create **et** edit / img2img).

### `GET /api/aichatpro/models`

Scrape le bundle JS du site et renvoie les modèles (14 image + 40 texte au 2026-10-10).
Cache 1 h ; repli automatique sur une liste statique si le scraping échoue.

| Paramètre | Description |
|---|---|
| `type` | `all` (défaut) \| `image` \| `text` |
| `refresh` | `1` pour forcer un nouveau scraping |

```bash
curl "https://<deploy>.vercel.app/api/aichatpro/models?type=image"
```

Modèles image scrapés (catégorie → modèles) :

| Catégorie | Modèles |
|---|---|
| GPT Image (OpenAI) | `gpt-image-2.5-flare`*, `gpt-image-2.5-sunburst`, `gpt-image-1.5`, `gpt-image-2` |
| Nano Banana (Google) | `gemini-3.1-flash-image`*, `gemini-3-pro-image-preview` |
| Stability | `stable-diffusion-3.5-medium`*, `stable-diffusion-3.5-large-turbo` |
| Flux (BFL) | `flux-2-klein-4b`*, `flux-2-flex`, `flux-2-pro` |
| Leonardo | `leonardo-phoenix-1`*, `leonardo-vision-xl`, `leonardo-diffusion-xl` |

`*` = modèle "free". Les modèles PRO fonctionnent aussi en session anonyme dans nos
tests, mais le quota est limité côté site.

### `GET/POST /api/aichatpro/image` (create ou edit auto)

### `GET/POST /api/aichatpro/image/edit` (image-to-image explicite)

Mêmes paramètres que `/api/image/edit`, plus `model` :

| Paramètre | Description |
|---|---|
| `prompt` | ✅ consigne |
| `image` | ✅ (édition) data URL, URL http(s) ou base64 |
| `mime_type` / `mime` | type MIME pour base64 brut |
| `model` | id, label, `landingName` ou catégorie (ex. `nanobanana`, `flux-2-pro`, `Leonardo Phoenix 1.0`). Défaut : `gpt-image-2.5-flare` |
| `uid` | identifiant appelant (échoé) |
| `cookie` | cookie `anon-id` (session abonnée) pour réutiliser le quota / accéder aux PRO |
| `url_only` | `1` → renvoie juste `source_url` (pas de téléchargement/base64) |

```bash
# Création
curl "https://<deploy>.vercel.app/api/aichatpro/image?prompt=un%20renard%20aquarelle&model=flux"

# Image-to-image (Nano Banana)
curl -X POST "https://<deploy>.vercel.app/api/aichatpro/image/edit" \
  -H "Content-Type: application/json" \
  -d '{"prompt":"transforme en dessin animé","image":"data:image/jpeg;base64,...","model":"nanobanana"}'
```

Réponse : `{ prompt, mode, uid, model, source_url, image:{mime_type,data}, dataUrl, daily_messages_left }`

### Fonctionnement interne (reverse-engineered)

```
POST /api/chat/message/init   -> chatId + quota        (cookie anon-id)
POST /api/chat/upload-url     -> signedRequest + url   (puis PUT vers S3)
POST /api/chat/message/image  -> flux NDJSON ... { type:"image_done", url }
```

L'édition = la même route `message/image` avec `edit:true` et l'image téléversée dans
`files`. Constantes réglables : `AICHATPRO_BASE_URL`, `AICHATPRO_LOCALE`,
`AICHATPRO_TIMEZONE`, `AICHATPRO_USER_AGENT`.

*Projet éducatif non officiel — l'usage programmatique peut être contraire aux CGU
du site et le comportement des endpoints peut changer à tout moment.*

---

## 🖼️ picyep.com — modification d'image anonyme + rotation de quota

Module indépendant ajouté sans toucher à la logique existante (chati.pro / ai-chatpro.com).
PicYep n'a pas d'API officielle : ce module reproduit le **flux visiteur (anonyme)**
du site (obtenu par analyse du code client + capture du trafic réseau).

**Protocole** (4 étapes, sans compte) :

1. `POST /api/guest/generate` (JSON) → `{ token, status, dailyUsed, dailyLimit }`
   (corps : `prompt`, `images` = data URL base64 des références, `aspectRatio`, `resolution`)
2. `GET /api/guest/status/{token}` → polling → `{ status, previewUrl }`
3. `GET /api/guest/image/{token}?preview=1` → image générée (WebP 512 px)

La sortie gratuite est une **prévisualisation 512 px**. Les références sont
transmises en **data URL base64** (pas d'endpoint d'upload : `/api/image/reference-stage`
demande une authentification).

### Technique de rotation (pour dépasser 5 modifications/jour)

Le quota visiteur est lié à la **session/cookie** (chaque session recommence à
`dailyUsed=1`). Le connecteur gère un **pool d'identités** (proxy + session
propre) et **tourne automatiquement** :
- quand le **quota local** (`daily_limit`) est atteint,
- quand le serveur signale un quota épuisé (`authentication_required`,
  `preview_unavailable`, `GUEST_INSUFFICIENT_CREDITS`).

À chaque rotation, la **session est renouvelée** (nouveau cookie) → nouveau
quota de 5. Avec **N identités**, le quota théorique = **N × 5 par jour**.

### Utilisation

```bash
# Modification d'image (édition)
curl "http://localhost:3000/api/picyep/image/edit?prompt=changer%20le%20fond%20en%20plage&image=https://exemple.com/photo.jpg"

# Création texte→image
curl "http://localhost:3000/api/picyep/image?prompt=un%20chat%20roux,%20photorealistique"

# État du pool de rotation
curl "http://localhost:3000/api/picyep/status"
```

**POST** (image en data URL, plus propre pour les grosses images) :
```bash
curl -X POST http://localhost:3000/api/picyep/image/edit \
  -H "Content-Type: application/json" \
  -d '{"prompt":"changer le fond en plage","image":"data:image/jpeg;base64,..."}'
```

### Paramètres

| Paramètre | Défaut | Description |
|---|---|---|
| `prompt` | — | **Requis.** Consigne de modification/génération. |
| `image` | — | Référence (édition) : data URL, URL http(s) ou base64. |
| `mime_type` | auto | Type MIME de la référence. |
| `aspect_ratio` | `1:1` | `1:1`, `4:5`, `9:16`, `3:4`, `16:9`, … |
| `resolution` | `0.5K` | `0.5K` (gratuit) ou `1K`. |
| `fast_mode` | `false` | booléen. |
| `poll_timeout` | `600000` | délai max de polling (ms). |
| `url_only` | `false` | si `true`, renvoie seulement l'URL (pas le base64). |

### Variables d'environnement (rotation)

| Var | Description |
|---|---|
| `PICYYEP_BASE_URL` | URL de base (défaut `https://picyep.com`). |
| `PICYYEP_PROXIES` | Proxies résidentiels, virgule-séparés → pool d'identités. |
| `PICYYEP_COOKIES` | Cookies de sessions, virgule-séparés (multi-comptes). |
| `PICYYEP_DAILY_LIMIT` | Quota local par identité (défaut `5`). |
| `PICYYEP_USER_AGENT` | User-Agent. |

Exemple avec rotation sur 3 proxies :
```bash
PICYYEP_PROXIES="http://u:p@proxy1:port,http://u:p@proxy2:port,http://u:p@proxy3:port" \
PICYYEP_DAILY_LIMIT=5 node server.js
```

### Fichiers ajoutés

| Fichier | Rôle |
|---|---|
| `lib/picyep.js` | Connecteur core : session, identités, rotation, flux visiteur. |
| `lib/picyep-http.js` | Factory de handlers HTTP (réutilise `applyCors`/`resolveImageInput` de `lib/chati.js` sans les altérer). |
| `api/picyep/image.js` | Route `/api/picyep/image` (create/auto). |
| `api/picyep/image-edit.js` | Route `/api/picyep/image/edit` (édition). |
| `api/picyep/status.js` | Route `/api/picyep/status` (état du pool). |

> Le support de proxy est réel (tunnel CONNECT via `http`/`https`, zéro dépendance).
> Préférez des **proxies résidentiels** : PicYep peut refuser l'éligibilité
> visiteur depuis une IP de serveur/datacenter. Le quota est par session/cookie,
> donc la rotation fonctionne même sur une IP unique (sessions distinctes).

---

## Modèles disponibles

`GET /api/models` renvoie la liste complète (source : `https://chati.pro/v1/models`, vérifiée le 2026-12-26). Résumé :

| id | Nom | Alias |
|---|---|---|
| `gpt-6-luna` (défaut) | GPT-6 Luna | `gpt`, `gpt-6`, `luna` |
| `gemini-3.1-flash-lite` | Gemini 3.1 Flash-Lite | `gemini`, `flash` |
| `anthropic/claude-haiku-5.5` | Claude Haiku 5.5 | `claude`, `anthropic`, `haiku` |
| `deepseek/deepseek-v4.1-flash` | DeepSeek V4.1 Flash | `deepseek`, `v4.1` |
| `qwen/qwen3.7-flash` | Qwen 3.7 Flash | `qwen`, `qwen3.7` |
| `meta-llama/llama-4-scout` | Llama 4 Scout | `llama`, `meta`, `scout` |
| `mistralai/mistral-small-2603` | Mistral Small | `mistral`, `small` |

---

## Déploiement local

```bash
node server.js
curl "http://localhost:3000/api/chat?prompt=bonjour&uid=123"
curl "http://localhost:3000/api/image?prompt=un%20chat%20orange"
curl "http://localhost:3000/api/models"
```

## Déploiement Vercel

```bash
npm i -g vercel
vercel
# ou importez le repo sur https://vercel.com/new
```

`vercel.json` configure les routes `/api/chat`, `/api/models`, `/api/image`,
`/api/image/edit` avec CORS activé et une durée max de 120 s pour la génération d'images.

## Avertissement

Projet à but éducatif, non affilié à chati.pro. Les endpoints internes peuvent
changer à tout moment — les constantes se règlent dans `lib/chati.js` (via
variables d'environnement `CHATI_BASE_URL` / `CHATI_CLIENT_HEADER` si besoin).
