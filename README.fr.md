# Voice Hold

**Maintenir une touche, parler, et les mots s'écrivent là où est le
curseur.** La dictée « appuie et parle », pour GNOME, entièrement
hors-ligne.

[English version](README.md)

![Maintenir Ctrl+Espace et parler](docs/demo-dictation.gif)

- **Maintenez `Ctrl+Espace`** et parlez ; relâchez pour arrêter. **Tapez**-le
  brièvement pour dicter mains libres (un second appui, `Échap` ou quelques
  secondes de silence arrêtent).
- Ou dites le **mot de réveil** (en option, éteint par défaut ; « Hé Kodiak »
  sauf si vous en choisissez un autre) : une dictée mains libres démarre sans
  toucher au clavier. Le mot est reconnu sur votre
  ordinateur ; l'écoute se met en pause quand l'écran est verrouillé ou
  qu'une autre application enregistre.
- Le texte arrive **dans le champ sous le curseur**, bloc par bloc, pendant
  que vous parlez : un aperçu gris en direct, puis chaque phrase est tapée
  pour de bon. Dans les applications qui ne reçoivent pas directement le
  texte dicté (beaucoup d'applications Electron), il est collé à la fin et
  reste dans le presse-papiers.
- Une pilule flotte en bas de l'écran, au-dessus du dock, avec le niveau du
  micro et les mots. Elle peut aussi pendre sous la barre du haut ou suivre
  le curseur de texte (réglages). Un son bref marque le début et la fin ;
  musique et vidéos se mettent en pause pendant que vous parlez.
- **Hors-ligne.** Français, anglais et 23 autres langues européennes, avec
  ponctuation et majuscules, reconnus sur votre processeur par Parakeet TDT
  0.6B « Ultra » (via sherpa-onnx). Ni compte, ni réseau, ni cloud. Ça marche dans
  l'avion.
- Commandes parlées : *nouvelle ligne* / *à la ligne* / *nouveau
  paragraphe* ; autocorrections (« à 14 h, non, je veux dire 15 h » donne
  « à 15 h », « oublie ça » efface la phrase) ; listes (« premièrement…
  deuxièmement… »).
- **Votre vocabulaire :** noms et jargon écrits à votre façon, et
  remplacements (« mon adresse » devient l'adresse complète).
- **Modes** selon le type d'application (courriel, messagerie, code,
  autres) : tel quel, message soigné, courriel, notes ou votre propre
  consigne. Un mode fait réécrire tout le texte par un modèle de langue : le
  modèle local, ou un modèle cloud si vous l'activez (seul le texte part ;
  votre voix ne quitte jamais l'ordinateur).
- En option : des **commandes vocales**, éteintes par défaut (réglages, page
  *Commandes*). Un second raccourci (Ctrl+Alt+Espace) : maintenez-le, dites quoi
  faire, relâchez. Ouvrir une application, le volume, le mode sombre, un
  espace de travail… se font aussitôt ; une commande shell est d'abord
  affichée et ne s'exécute qu'après votre confirmation. Avec du texte
  sélectionné, ce que vous dites le réécrit (« plus court », « en
  anglais »). Les demandes que les règles ne connaissent pas passent par un
  petit modèle de langage que le moteur fait tourner sur votre ordinateur
  (llama.cpp), un téléchargement à part (`voice-hold-engine setup --commands`,
  ou le bouton Installer de cette page).
- Historique des dernières dictées, sur votre ordinateur seulement (éteint
  par défaut), et *Coller la dernière dictée* dans le menu de la barre du haut.
- Rien ne tourne quand vous ne dictez pas (sauf si le mot de réveil est
  activé) ; le modèle quitte la mémoire après quelques minutes d'inactivité.

Deuxième membre de la famille *Hold* après
[Accent Hold](https://github.com/d101c/accent-hold).

## Installation

**En une ligne :** elle installe l'extension, le moteur vocal et ses modèles
(environ 520 Mo avec le modèle par défaut, dans votre dossier personnel), et annonce ce qu'elle va faire
avant de le faire :

```bash
curl -fsSL https://gnome-details.web.app/voice-hold/install.sh | bash -s -- voice-hold
```

Fermez puis rouvrez la session : une notification indique que Voice Hold est prêt.

**Sans terminal :** installez l'extension, puis appuyez sur
`Ctrl`+`Espace` (ou sur le bouton *Installer* de la notification). Les réglages
s'ouvrent sur une page *Installation* : un bouton *Installer* télécharge le
moteur vocal et le modèle que vous choisissez (140 à 520 Mo) dans votre dossier personnel, et
un champ permet d'essayer la dictée sur place.

**À la main :** deux parties, le moteur (un petit programme Python) et l'extension.

```bash
pipx install git+https://github.com/d101c/voice-hold#subdirectory=engine
voice-hold-engine setup
```

`setup` télécharge les modèles (~470 Mo, 650 Mo décompressés, une fois ;
chaque fichier est vérifié contre une empreinte SHA-256 épinglée) et
enregistre le moteur comme service D-Bus que GNOME Shell lance à la
demande. `uv tool install` marche aussi. Nécessite Python ≥ 3.12 et PipeWire
(tout GNOME récent).

Puis l'extension depuis extensions.gnome.org (bientôt), ou depuis les
sources :

```bash
git clone https://github.com/d101c/voice-hold && cd voice-hold
./pack.sh && gnome-extensions install --force voice-hold@griffit.gmail.com.shell-extension.zip
```

Déconnectez-vous puis reconnectez-vous (Wayland), activez *Voice Hold*,
cliquez dans un champ texte, maintenez `Ctrl+Espace` et parlez.

## Modèles de reconnaissance

Rien n'est téléchargé avant votre choix. La page *Installation* des réglages
liste les modèles, et l'on peut changer ensuite : un autre modèle se
télécharge d'un clic, sert dès la dictée suivante, et celui dont on ne veut
plus s'y supprime.

| Modèle | Langues | Téléchargement | Mémoire | Vitesse | Mots faux, français spontané |
|---|---|---|---|---|---|
| **Parakeet Ultra** (par défaut) | 25 langues européennes | 487 Mo | environ 1,1 Go | 1× | environ 1 sur 10 |
| **FastConformer, 4 langues** | anglais, allemand, espagnol, français | 107 Mo | environ 0,5 Go | environ 3× plus rapide | environ 1 sur 4 |
| **FastConformer, 10 langues** | ces quatre-là, biélorusse, croate, italien, polonais, russe, ukrainien | 107 Mo | environ 0,5 Go | environ 3× plus rapide | environ 1 sur 3 |

Mesuré sur un portable quatre cœurs de 2019 (i7-8565U) avec des
enregistrements de réunions ; sur de la lecture, les modèles légers sont bien
plus proches du modèle par défaut. En terminal :
`voice-hold-engine setup --model light` (ou `light-10`, `ultra`),
`voice-hold-engine models` les liste et `models --remove NOM` en supprime un.

## Traduction

Désactivée par défaut. Parlez dans votre langue, le texte s'écrit dans une
autre : *Réglages › Modes › Traduction* contient l'interrupteur, la langue
(23 au choix), la formulation et un second raccourci facultatif, *Dicter et
traduire*, pour ne traduire que de temps en temps ; le menu de la barre du
haut l'active et change la langue aussi.

- **Comme un natif** réécrit vos idées comme les dirait quelqu'un qui a
  grandi avec la langue ; **Proche de ce que j'ai dit** garde vos phrases.
- Toute la dictée s'écrit quand vous vous arrêtez, pas bloc par bloc : elle
  passe d'abord par un modèle de langue. Celui du cloud si vous l'avez activé
  (*Réglages › Cloud*, votre propre clé, seul le texte part ; environ une
  seconde), sinon le modèle local des commandes vocales (environ 1,3 Go à
  télécharger une fois, cinq secondes par phrase environ sur ce même
  portable, et un anglais plus plat). Sans l'un ni l'autre, le texte est
  écrit tel que dit.
- Elle s'ajoute au mode de l'application : un e-mail dicté en français peut
  sortir en e-mail en anglais.

## Prérequis et limites

- GNOME Shell 45 à 51 sous Wayland.
- Fonctionne dans les applications qui utilisent le protocole Wayland
  text-input (GTK 4, GTK 3, Qt, Electron en Wayland, Firefox…). Les
  terminaux reçoivent les blocs finaux mais pas l'aperçu gris. Les
  applications X11 ne sont pas prises en charge.
- Processeur seulement. Sur un portable quatre cœurs de 2019, une phrase de
  5 secondes est tapée environ une demi-seconde après la pause ; le modèle
  occupe ~1,1 Go de RAM quand il est chargé et met ~5 s à se charger la
  première fois.

## Désinstaller, mettre à jour

```bash
voice-hold-engine uninstall --models   # retire le fichier de service D-Bus et les modèles
pipx uninstall voice-hold-engine       # ou : uv tool uninstall voice-hold-engine
```

Sans `--models`, les modèles restent (`~/.local/share/voice-hold/models`).
Pour mettre le moteur à jour, `pipx reinstall voice-hold-engine` (ou `pipx
install --force git+…`) suffit : le fichier de service pointe vers
l'interpréteur de l'environnement pipx, dont le chemin ne change pas.
`voice-hold-engine status --verify` contrôle les fichiers de modèle contre
leurs empreintes.

## Réglages

Raccourci, geste (maintien / appui / les deux), seuil d'appui, délai de
silence, mot de réveil, sons, pause de la musique, nettoyage du texte
(hésitations, autocorrections, polissage facultatif par le LLM local),
vocabulaire et remplacements, modes par application, historique, pilule
(affichée ou non ; en bas, sous la barre du haut ou à côté du curseur de
texte) et indicateur de barre supérieure. La page de réglages montre aussi l'état du moteur et la
commande d'installation. La méthode `Speak` du moteur (texte, langue) est à
la disposition des autres programmes du bus de session ;
`voice-hold-engine status` liste les voix installées.

## Sécurité

Le moteur est un service D-Bus de session (`org.griffit.VoiceHold`), comme
tout service utilisateur : chaque processus de votre session peut l'appeler
et lire ses signaux, avec vos propres droits. Le moteur n'écrit rien sur le
disque et rien ne quitte la machine, mais un autre processus local pourrait
lancer une dictée ou lire le texte reconnu ; le bus de session n'offre pas
de contrôle d'accès plus fin.

## Feuille de route et tickets

Défauts, idées, travail prévu et essais encore à faire sont suivis dans les
[tickets GitHub](https://github.com/d101c/voice-hold/issues) ; ce qui est
prévu pour la prochaine version est regroupé dans un jalon (milestone).

- **Signaler un défaut :** ouvrez un ticket avec votre distribution, votre
  version de GNOME Shell, ce que vous avez fait, ce que vous attendiez et ce
  qui s'est passé, avec les erreurs affichées par
  `journalctl -b /usr/bin/gnome-shell`.
- **Suivre le projet :** les nouvelles versions sont annoncées sur Mastodon,
  [@d101c@mastodon.social](https://mastodon.social/@d101c).
- **Proposer une idée :** ouvrez un ticket qui décrit ce que vous voulez faire.

## Comment il a été fait

Voice Hold a été développé avec l'aide importante d'un assistant de code IA
(Claude, d'Anthropic), qui a écrit la plus grande partie du code. L'auteur a
choisi les fonctions et l'approche, relit les changements, s'en sert sur son
propre portable (GNOME 51, français et anglais) et maintient le projet. Le
moteur est couvert par 473 tests pytest et l'extension par des fichiers de
test gjs (`extension/tests/`) ; un banc GNOME Shell sans écran
(`tools/headless/`) joue une voix enregistrée à travers une dictée entière, et
chaque version est installée de zéro sur une machine virtuelle propre avant
d'être annoncée. Les taux d'erreur cités dans ce README viennent de parole
enregistrée en français et en anglais, pas d'impressions. Les rapports de bogue
sont lus et traités par un humain.

## Licences

Voice Hold (extension et moteur) est sous **GPL-2.0-or-later** : le texte de
la GPLv2 est dans [LICENSE](LICENSE) et [engine/LICENSE](engine/LICENSE),
et toute version ultérieure est permise. Ce « ou ultérieure » compte : le
moteur utilise sherpa-onnx, sous Apache-2.0, compatible avec la GPLv3 mais
pas avec la GPLv2 seule ; l'ensemble est distribué aux conditions de la
GPLv3.

Composants du moteur : Parakeet Ultra (Moondream, CC-BY-4.0, post-entraîné
à partir de Parakeet TDT 0.6B v3 de NVIDIA ; téléchargé par vous à `setup`,
non redistribué ici), Silero VAD (MIT, idem), sherpa-onnx (Apache-2.0),
onnxruntime (MIT), dbus-fast (MIT), numpy (BSD-3-Clause). En option, pour
les commandes vocales et le polissage : le serveur llama.cpp (MIT) et le
modèle Qwen3.5-2B (Apache-2.0), téléchargés par vous à `setup --commands`,
non redistribués ici. Les modèles viennent de la release `asr-models` de
sherpa-onnx et sont vérifiés contre des empreintes SHA-256 épinglées dans
`engine/src/voice_hold_engine/models.py`. Le fichier
`engine/tests/data/cafe.wav` est une phrase synthétisée avec Piper et
enregistrée par nous : aucune voix réelle.
