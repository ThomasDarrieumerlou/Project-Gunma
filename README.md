# Project Gunma

Jeu de course arcade original, de jour comme de nuit, sur de vraies routes de montagne reconstruites depuis des données réelles.

Trois descentes : le mont Haruna depuis le col de Yaseone, le mont Akagi de l'office de tourisme au parking Himeyuri, et le mont Rokko.
Deux modes : **Chrono**, sur la descente, et **Balade libre**, depuis le même départ, sur toutes les routes, sans chrono ni arrivée.

```sh
npm install
npm run dev
```

| Commande | Rôle |
|---|---|
| `npm run dev` | Lancer le jeu |
| `npm test` | Tests, dont un pilote automatique qui parcourt chaque map |
| `npm run lint` / `npm run typecheck` | Contrôles du code |
| `npm run build` | Version de production dans `dist/` |
| `npm run build:map -- haruna` | Générer une map (sans nom : toutes) |

## Mise en ligne

Chaque `git push` sur `main` reconstruit le jeu et met à jour <https://thomasdarrieumerlou.github.io/Project-Gunma/>
(`.github/workflows/pages.yml`). À faire une seule fois sur GitHub : Settings > Pages > Source > « GitHub Actions ». Si la construction échoue,
l'ancienne version reste en ligne ; le détail est dans l'onglet Actions. Les fichiers de `public/` se chargent par un chemin sans `/` au début :
le site est dans un sous-dossier.

## Multijoueur

Les navigateurs se parlent directement ([Trystero](https://github.com/dmotz/trystero), WebRTC) : pas de serveur ni de compte. Des relais publics
servent seulement à mettre en contact les joueurs qui ont le même code. Tout est dans `src/net/`, et `Link.ts` est le seul fichier qui connaît Trystero.

Le salon est dans la boutique du menu principal : pseudo, code ou lien d'invitation, joueurs, « prêt », et les règles de la partie, choisies par l'hôte.
Chaque joueur envoie sa fiche aux autres (`card.ts`, où tout ce qui est reçu est contrôlé) et `Lobby.ts` en tire la même liste pour tous. Si l'hôte part, le plus ancien
prend sa place. Lancer une partie seul fait quitter le salon.

La balade à plusieurs :

- Chaque ordinateur calcule sa propre voiture et envoie sa position 20 fois par seconde (`Convoy.ts`). Les voitures ne se touchent pas : de près, elles deviennent transparentes.
- Les autres sont montrées avec un léger retard, qui suit la qualité du réseau, pour que leur mouvement reste régulier (`Stream.ts`).
- La météo et l'heure sont celles du premier arrivé qui roule (`isLead`) : lui seul peut les changer avec <kbd>H</kbd>, <kbd>P</kbd> et <kbd>J</kbd>.
- <kbd>Échap</kbd> n'arrête pas le monde : la voiture freine et le joueur est « absent ». La carte arrête sa voiture sur place, pas celle des autres.
- Le jeu ne connaît que l'interface `Company` (`src/game/others/Company.ts`), que `Lobby` remplit.

La course :

- L'hôte choisit le mode Course. Le départ est donné à tous au même instant de l'horloge commune, 5 secondes après que le dernier est sur la grille, ou au bout d'une minute sans les retardataires (`giveStart` dans `Lobby.ts`).
- Le temps est celui de cette horloge, pas celui de la simulation : un ordinateur lent n'est pas avantagé (`Contest.ts`).
- La place sur la grille tourne à chaque revanche. Les écarts se mesurent au même point de la route (`Posts`).
- Qui part ou se déconnecte est noté « abandon », sans arrêter les autres. Le départ et les temps arrivés restent connus même si l'hôte s'en va.
- Une course entre joueurs ne compte ni pour le record ni pour le fantôme.

Le reste :

- On entend le moteur des voitures proches (`EngineVoice.ts`), et chaque choc est envoyé puis rejoué, pour donner les mêmes bosses et les mêmes pièces perdues (`Wreck.ts`, `notes.ts`).
- <kbd>1</kbd> à <kbd>4</kbd> envoient un message. En balade, le menu téléporte derrière un ami.
- Tout ce qui vient d'un autre joueur est vérifié dans `card.ts` et `notes.ts`. Il faut augmenter `PROTOCOL` dès que ces messages changent.

| Pour changer | Où |
| --- | --- |
| Le compte à rebours et l'attente des retardataires | `COUNTDOWN` et `PATIENCE` dans `src/net/Lobby.ts` |
| Les messages rapides | `words` dans `src/game/others/notes.ts` |
| La distance où l'on entend un moteur | `convoySettings.heard` dans `src/game/others/Convoy.ts` |
| La distance où une voiture devient transparente | `convoySettings` dans `src/game/others/Convoy.ts` |
| Le nombre de joueurs | `MAX_PLAYERS` dans `src/net/Link.ts` et `MOST` dans `Convoy.ts` |
| La taille des pseudos | haut de `src/game/others/NameTag.ts` |

**À augmenter à la main** : `PROTOCOL` dans `card.ts`, dès que ce qui est envoyé ou une map change. Deux versions différentes refusent alors de jouer ensemble, au lieu de mal se comprendre.

`reseau.html` teste la connexion entre deux appareils :
[en ligne](https://thomasdarrieumerlou.github.io/Project-Gunma/reseau.html), ou <http://localhost:5173/reseau.html> avec `npm run dev`.
Il n'y a pas de relais de secours : si un réseau interdit la connexion directe, la page le dit.

## Structure

```
maps/<id>.json            Description d'une map : le seul fichier à écrire
scripts/build-map/        Données réelles → public/maps/<id>
  osm.mjs                   Tracé et voies (tous pays)
  sources/japan.mjs         Relief, bords de route et règles de circulation du pays
  road.mjs terrain.mjs      Mesure de la route, ajustement du terrain
  lanes.mjs                 Nombre et largeur des voies, accotements
  strip.mjs                 Recalage de la route sur le relief
  fairing.mjs               Lissage du tracé, sans les petites ondulations
  quality.mjs               Contrôle de chaque route contre le LiDAR
  verges.mjs                Relief fin au bord des routes
  roadsides.mjs             Sols, caniveaux et murs le long des routes
  bridges.mjs               Ponts : vide sous la route, sol en dessous
  streams.mjs               Eau des ruisseaux
  rails.mjs                 Emplacement et type des glissières, bornes réfléchissantes
  junctions.mjs             Raccord des routes entre elles
  buildings.mjs             Contours et hauteurs des bâtiments
  places.mjs                Lieux où se téléporter
  signs.mjs                 Règles de circulation et panneaux
  guides.mjs                Panneaux de direction
  branches.mjs              Petites routes : traits de la carte et amorces aux carrefours
  sights.mjs                Pylônes, torii, cascades, falaises
  marks.mjs                 Marquages au sol : flèches, 止まれ, losanges, vitesses
  pavement.mjs parkings.mjs Carrefours et parkings
  lamps.mjs                 Lampadaires
public/maps/              Maps générées et index.json, la liste lue par le menu
src/map/                  Carte du jeu : fond, routes, icônes, relief calculé à part
src/game/                 Moteur, sans aucune dépendance à Vue
  stations.ts grime.ts      Stations-service et saleté de la voiture
  track.ts network.ts       Une route, puis toutes les routes reliées
  groundMarks.ts            Dessins et dimensions des marquages au sol
  car.ts race.ts            Voiture et règles des deux modes, testées sans rendu
  physics/                  Moteur physique Jolt : monde solide et châssis
  rails/                    Glissières : dessin, déformation, rupture et débris
  clutter/                  Objets légers sur la route : travaux, restes d'orage
  poles/                    Panneaux et lampadaires : choc, pliage, extinction
  damage/                   Carrosserie : tôle froissée, pièces qui pendent ou tombent
  vehicles/                 Une fiche par véhicule
  others/                   Voitures conduites ailleurs : le fantôme et les autres joueurs
  audio/                    Bruits de la voiture
  lighting/                 Heure, soleil, lune, ciel et allumage des lumières
  weather/                  Météo du moment : pluie, route mouillée, adhérence, ciel couvert
  view/                     Ce qui est chargé autour de la caméra, finesse du relief et de l'image
  maps.ts                   Chargement des maps
  scenery/                  Relief, route, panneaux, lampadaires, forêt, eau, bâtiments, voiture
  Game.ts                   Scène Three.js et boucle de jeu
src/composables/useGame.ts  Lien entre le moteur et Vue
src/home/                   Menu principal : la station-service en 3D
src/gamepad/                Manette : boutons, menus, vibrations
src/radio/                  Autoradio : stations et lecteurs de musique
src/components/             Interface
```

## Véhicules

Un véhicule est un fichier de données dans `src/game/vehicles/`, au format `VehicleSpec` (`spec.ts`) :

- `dimensions` : cotes réelles en mètres. Le modèle 3D, les collisions et la caméra les suivent ;
- `physics` : masse, moteur, boîte, transmission, direction, freins, suspension, pneus (voir plus bas) ;
- `look` : couleur, silhouette vue de côté (de 0 à 1 en longueur et en hauteur) et aileron ;
- `damage` : zones de déformation, solidité des pièces et des phares, pour l'œil seulement ;
- `sound` : enregistrements du moteur, pour l'oreille seulement.

Régler une voiture : modifier son fichier. En ajouter une : copier `coupe.ts`, changer `id` et les valeurs, puis l'ajouter à la
liste de `index.ts`. `npm test` vérifie alors sa taille, ses roues, son accélération et son freinage. Ajouter une information à tous les
véhicules : la déclarer dans `spec.ts`, et TypeScript signale chaque fichier à compléter.

`physics/chassis.ts` (conduite) et `scenery/carModel.ts` (modèle 3D) lisent ces données et ne connaissent aucune voiture en
particulier.

La Sazanami GT est un coupé original, dans l'esprit des japonaises des années 80. `scenery/carBody.ts` dessine sa carrosserie d'après la fiche :
la silhouette vient de `look.body` et `look.cabin` (que les collisions suivent aussi), et les constantes en tête du fichier donnent le reste :
`PLAN` (largeur vue de dessus), `SECTION` (galbe des flancs), `FLARE` (ailes élargies), `HOOD` (capot), `DOOR` (portes), `SPOKES` (jantes).

### Régler la conduite

Dans le fichier du véhicule, `handling` règle la conduite, arcade : comment la voiture tourne et dérive. `physics` règle ce que
[Jolt Physics](https://github.com/jrouwe/JoltPhysics.js) simule, 120 fois par seconde : moteur, boîte, freins, poids,
suspension, chocs et sauts. Ses valeurs sont celles d'origine de Jolt, sauf celles marquées `chosen`.

| Pour | Changer |
|---|---|
| Tourner plus court à basse vitesse | `handling.turnRadius` plus bas |
| Plus d'adhérence en virage | `handling.cornering` |
| Une direction plus ou moins vive | `handling.steerResponse` |
| Des dérives plus longues et plus larges | `handling.driftGrip` plus bas |
| Des dérives qui tournent plus | `handling.driftCornering` |
| Perdre moins de vitesse en dérive | `handling.driftKeepSpeed` (1 : aucune perte) |
| Plus ou moins de puissance | `physics.engine.maxTorque` |
| Passer les vitesses plus tôt ou plus tard | `physics.gearbox.shiftUpRpm`, `shiftDownRpm` |
| Freiner plus fort | `physics.brakes.front`, `rear` |
| Des pneus qui lâchent plus tôt au lieu de tout encaisser | `handling.tyreLimit` plus bas |
| Une caisse qui penche plus ou moins en virage | `physics.suspension.rollCentre` (`centreOfMass` : à plat, 0 : elle peut basculer) |
| Permettre ou empêcher les tonneaux | `physics.suspension.maxLean`, en degrés (moins de 60 : elle retombe toujours sur ses roues, 180 : aucune limite) |
| Une caisse plus ferme | `physics.suspension.frequency`, `antiRollFront`, `antiRollRear` |

Une dérive commence au frein à main, ou en freinant dans un virage à plus de 58 km/h. Jamais seule.

`physics/World.ts` rend solides le relief, la route, les glissières, les murs, les bâtiments et les troncs d'arbre. Un décor
devient solide avec `mesh.userData.solid`, qui donne sa matière (`road`, `ground`, `wall` ou `tree`), et `FRICTION` l'adhérence
de chacune. Seul ce qui entoure la voiture est solide (`SOLID`, `GROVE`) : la mémoire du moteur ne dépend donc pas de la taille
de la map. La voiture peut quitter la route : <kbd>R</kbd> l'y remet. En Chrono, elle y revient seule à 15 m du bord.

## Clavier, souris et manette

Les trois marchent en même temps. Brancher une manette puis appuyer sur un bouton suffit : l'aide à l'écran affiche alors ses boutons (noms Xbox
ou PlayStation). `src/gamepad/` :

| Pour | Changer |
|---|---|
| Quel bouton fait quoi en conduisant | `DRIVING` dans `layout.ts`, et l'aide dans `components/ControlsHelp.vue` |
| Direction plus fine ou plus vive, zone morte | `padSettings` dans `layout.ts` (`curve`, `stickRest`) |
| Vitesse de la caméra au stick droit | `look.stick` dans `src/game/view/cameraSettings.ts` |
| Force des vibrations | `rumbleSettings` dans `src/game/controls.ts`. Elles se coupent dans le menu |
| Vibrations du freinage et de la limite de blocage | `brakeFeel` dans `src/game/controls.ts` ; leur part dans les gâchettes et les poignées : `BRAKING` dans `src/gamepad/PadReader.ts` |

Un bouton équivaut à une touche : une nouvelle touche du jeu n'a besoin que d'une ligne dans `DRIVING`. Dans les menus, la croix déplace la
sélection (`focus.ts`) ; un panneau posé par-dessus porte `data-pad-scope`, et son bouton de retour `data-pad-back`. Seules les manettes que le
navigateur reconnaît (`mapping: 'standard'`) sont lues. Firefox et ses dérivés (Zen) lisent la manette mais ne la font pas
vibrer : le menu le dit.

## Caméra

<kbd>C</kbd> change de vue : extérieure, capot, intérieure. Le jeu retient la dernière. `src/game/view/CarCamera.ts` suit la voiture, ou s'y
accroche, et réagit aux forces qu'elle subit.

Souris, bouton maintenu sur l'image, ou stick droit de la manette : la caméra tourne autour de la voiture, ou le conducteur tourne la tête. En
roulant, elle revient seule vers la route ; à l'arrêt, elle reste où on l'a mise. Les réglages sont dans `cameraSettings.ts` :

| Pour | Changer |
|---|---|
| Tourner la caméra plus ou moins vite | `look.mouse` (degrés par pixel), `look.stick` (degrés par seconde) |
| Son retour vers la route | `look.stays` (secondes d'attente), `look.back` (vitesse du retour) |
| Jusqu'où elle tourne, dans chaque vue | `look.limits`, en degrés |
| Des mouvements plus doux ou plus vifs | `settle`, en secondes : plus long, plus doux |
| Reculer moins à l'accélération, avancer moins au freinage | `surge.gap`, `surge.pitch` |
| Pencher moins en virage | `bend.roll`, `bend.aim` |
| Un champ de vision plus ou moins large avec la vitesse | `fov` : à l'arrêt, puis à 130 km/h |
| La vue qui se rétrécit à très haute vitesse | `tunnel` : degrés perdus et bords assombris à 200 km/h |
| Vibrer plus ou moins à haute vitesse | `shake.speed`, en degrés |
| Un flou plus ou moins fort sur les côtés | `blur.length` ; `blur.clear` pour la largeur de la zone nette |
| La déformation à haute vitesse | `lens` pour les bords, `carLens` pour la voiture |
| Se rapprocher pendant un gros freinage qui dure | `hardBraking` |
| La traînée des feux arrière | `trail` : longueur, force au freinage et de nuit, inertie (`lag`), animation (`life`) |
| La force et l'écart des deux phares | `HEADLIGHT`, `SPLAY` et `AIM` dans `scenery/carModel.ts` |
| Les phares qui se resserrent avec la vitesse | `beam` : demi-angle en degrés, à basse puis à haute vitesse |
| Sentir la vitesse plus tôt ou plus tard | `rush` : début et fin de la vibration, du flou et des traînées, en m/s |
| La place et le champ des vues capot et intérieure | `onboard.hood`, `onboard.cockpit` ; les yeux du conducteur : `look.eyes` dans la fiche du véhicule |
| Sentir plus ou moins les bosses dans ces vues | `onboard.steady` : plus bas, plus doux |

L'habitacle (`src/game/scenery/cockpit.ts`, `cockpitSettings`) se construit d'après la fiche du véhicule : tableau de bord, volant qui tourne,
compte-tours et compteur, rétroviseurs sans reflet, essuie-glaces. Il se dessine à part, par-dessus la route, et seulement dans cette vue.

### Pluie, neige et givre sur l'écran

`src/game/view/ScreenWeather.ts` calcule ce qui se dépose sur la vitre, `ScreenPass.ts` le dessine en même temps que le flou de vitesse. La pluie
ruisselle : `Droplets.ts` déplace chaque goutte selon la gravité, l'air, les virages et les freinages ; `WaterMap.ts` garde l'épaisseur d'eau
qu'elles laissent, qui sèche ou que l'essuie-glace efface. Tout se règle dans `screenSettings` :

| Pour | Changer |
|---|---|
| Plus ou moins de gouttes, de flocons | `rain.most`, `snow.most` |
| L'effet de la vitesse | `still` (part reçue à l'arrêt), `fast`, et `rain.blown` : vitesses où l'air chasse les gouttes |
| Le nombre de flocons en plus à grande vitesse | `hits` |
| Le voile d'eau qui trouble l'image sous une forte pluie | `film` : vues extérieure et capot, puis pare-brise |
| Le givre en bas de l'écran | `frost.lens` (extérieur, capot) et `frost.windscreen` (intérieur) : `height` et `shows` ; `frost.grows`, `frost.melts` |
| Le nombre de coulées et de petites gouttes | `drops.streams`, `drops.splashes` |
| La vitesse des coulées | `drops.blows` (air de la course), `drops.falls` (à l'arrêt), `drops.sways` (virages et freinages) |
| Des traînées plus longues ou plus sinueuses | `drops.dries`, `drops.wanders` |
| Les essuie-glaces | `wipers` : durée d'un passage, cadence, retour des gouttes |

Contre un mur ou une glissière, la voiture s'aligne quand elle fonce dedans, et s'en écarte dès que le volant tourne de l'autre côté :
`RAIL_TURN` et `LEAVING` dans `car.ts`.

## Glissières déformables

`railSpecs`, dans `src/game/rails/settings.ts`, décrit chaque type de barrière :

| `kind` | Aspect | Sous un choc |
|---|---|---|
| `beam` | Glissière blanche ondulée, embouts arrondis | Plie, puis casse à 0,8 m |
| `cable` | Cinq câbles, blocs d'ancrage en béton aux bouts | Souple : plie loin et longtemps, casse à 2 m |
| `pipe` | Trois tubes bruns | Comme la glissière, un peu plus faible |
| `concrete` | Muret de béton | Ne bouge jamais |
| `parapet` | Garde-corps de pont | Plie peu |

Réglages : `holds` (choc sans trace), `force` (résistance), `breaks` (enfoncement avant rupture), `reach` (longueur pliée), `section`
(profil dessiné), `post`, `tip` (embouts), `color` et `piece` (morceaux arrachés). `REFLECTORS` : mètres entre deux réflecteurs.
Un type de plus : son nom dans `RailKind` (`track.ts`), sa ligne dans `railSpecs`, sa règle dans `rails.mjs`.

Les réflecteurs renvoient la lumière des phares de nuit : blancs à gauche de la route, orange à droite (`scenery/reflectors.ts`).

L'acier résiste avec une force constante : la profondeur du pli vient donc de la vitesse, de l'angle et de la masse de la voiture, et
les chocs s'additionnent. Jolt ne connaît que des glissières rigides : `Car.ram` annule leur effet quand elles cèdent, puis applique la
résistance donnée par `GuardRails.hit`. Une poutre arrachée va d'un poteau au suivant (4 m). <kbd>Entrée</kbd> remet tout à neuf,
<kbd>R</kbd> garde les dégâts.

## Panneaux et lampadaires

`src/game/poles/settings.ts` règle les poteaux (panneaux, lampadaires, bornes réfléchissantes) : `holds` (choc sans trace), `force` (résistance de l'acier),
`liesDown` (enfoncement à partir duquel le poteau se couche), `curve` (longueur du pied qui se courbe) et `goesOut` (enfoncement qui
éteint le lampadaire). Un poteau plie sans jamais casser. La lumière et le halo suivent la tête du lampadaire penché.

Glissières et poteaux partagent l'interface `Yielding` (`physics/yielding.ts`) : pour qu'un autre objet cède sous la voiture, la mettre
en œuvre et l'ajouter à `World.yielding`.

## Dégâts de la voiture

Tout se règle dans `damage`, dans le fichier du véhicule :

| Pour | Changer |
|---|---|
| La vitesse de choc sans trace | `withstands` (m/s) |
| Une zone plus tendre ou plus rigide | `zones.front`, `rear`, `sides`, `roof` : `softness` (mètres par m/s perdu) et `limit` (écrasement maximal) |
| Des pièces plus ou moins solides | `parts` : `loosens` (elle pend) et `falls` (elle tombe), en mètres d'écrasement |
| Les phares et les feux arrière | `lamps.breaks` : l'écrasement qui les éteint |

`Car.takeBlows` donne chaque choc (où, dans quel sens, vitesse perdue). `Bodywork` enfonce la tôle, `CarDamage` décroche les pièces et
`LooseParts` les confie au moteur physique. Ajouter une pièce : son nom dans `PartName` (`spec.ts`), puis `addPart` dans `carModel.ts`.
Les dégâts ne changent pas la conduite. <kbd>Entrée</kbd> répare tout, <kbd>R</kbd> garde les dégâts.

## Menu principal et pause

Le jeu s'ouvre sur une station-service en 3D (`src/home/`), une scène à part, libérée avant chaque partie. On clique la voiture (GPS pour la
zone, puis chronomètre ou carte papier sur le siège passager), le garage (un objet par famille de réglages) ou la boutique, où se retrouver entre amis.
<kbd>Échap</kbd> ou B/○ revient en arrière ; un appui pendant un déplacement l'accélère. Les zones cliquables sont de vrais boutons posés sur les
objets : souris, clavier et manette marchent sans code en plus.

| Pour changer | Où |
| --- | --- |
| Les lieux, ce qui mène à quoi, un nouvel objet du garage | `src/home/views.ts`, son objet dans `createRooms` (`building.ts`), son panneau dans `HomeMenu.vue` |
| L'heure, la taille des bâtiments, la durée des animations | `homeSettings` dans `src/home/settings.ts` |
| Les cadrages et les trajets de la caméra | `shotOf` et `getIn`, `enterGarage`, `enterShop` dans `HomeScene.ts` |
| Les sons, dont l'accueil de la boutique | `HomeSounds.ts` |
| Les panneaux de réglages, partagés avec la pause | `src/components/settings/` |

En jeu, <kbd>Échap</kbd> (Menu ou Options à la manette) ouvre la pause : `src/components/PauseMenu.vue`.

## Fantôme

En Chrono, chaque arrivée plus rapide que le fantôme est enregistrée (20 positions par seconde) et roule dès le départ suivant. Il y a un fantôme par record :
même parcours, même météo, même usure, voiture d'origine ou modifiée. L'écart affiché compare les deux temps au même endroit de la route.
Il reste dans le cache du navigateur : vider les données du site l'efface. Il se coupe dans Conditions.

| Pour changer | Où |
| --- | --- |
| La couleur, la transparence, la distance où il s'efface | `ghostSettings` dans `src/game/others/Ghost.ts` |
| Ce qui est retenu d'une voiture | `src/game/others/pose.ts`, puis augmenter `VERSION` dans `Recording.ts` |
| La voiture allégée, qui servira aussi au multijoueur | `src/game/others/OtherCar.ts` |

## Garage et stations-service

Haruna a deux stations, à leur vraie place selon OpenStreetMap : au bord du lac et à Ikaho. S'arrêter dedans, puis <kbd>E</kbd> (B ou ○ à la manette). Le garage
se retrouve dans le menu principal, sans l'entretien : c'est le seul accès pour Rokko, qui n'a pas de station.

En balade libre sur Haruna, seule une station répare la voiture : <kbd>Entrée</kbd> ramène au départ sans rien remettre à neuf. En Chrono et sur Rokko, <kbd>Entrée</kbd> remet tout à neuf.

| Pour | Changer |
|---|---|
| Les couleurs, les finitions, l'effet et l'usure de chaque sorte de pneus | `src/game/vehicles/setup.ts` |
| Ce que changent le moteur, la boîte, la hauteur, la suspension, le freinage et le carrossage | `tunedParts` dans `src/game/vehicles/tuning.ts` : un choix de plus est une entrée de plus |
| Les réglages tout prêts (Descente, Drift…) | `presets` dans `src/game/vehicles/setup.ts` |
| La vitesse à laquelle la voiture se salit | `src/game/grime.ts` |
| La taille de l'auvent, de la boutique, de l'enseigne | haut de `src/game/scenery/stations.ts` |
| Le mouvement de la caméra du garage | `garageView` dans `src/game/view/GarageCamera.ts` |
| Ajouter une station | dans `parkings` de `maps/<id>.json` : `isStation`, `isOpen`, et un contour de quatre points qui commence par le côté route. Puis `npm run build:map -- <id>` |

Avec d'autres pneus ou d'autres réglages que ceux d'origine, le Chrono a son propre record (`isModified`). La peinture ne compte pas.

Les réglages multiplient les valeurs de la fiche du véhicule (`tune`), qui ne change jamais. Les jauges du garage sont calculées sans rouler, dans `src/game/vehicles/performance.ts` ;
un test les compare au moteur physique.

## Sensations

| Pour | Changer |
|---|---|
| La fumée des pneus en dérapage, sur route sèche | `smokeSettings` dans `view/Dust.ts` (`rate`, `size`, `life`, `opacity`) |
| L'eau soulevée en dérapage sous la pluie | `SLIDE_SPRAY` dans `view/Dust.ts` |
| Les étincelles contre une glissière ou un mur | `sparkSettings` dans `view/Sparks.ts` |
| Les retours de flamme | `exhaust` dans la fiche du véhicule : place des sorties, régime, nombre, son |
| Les disques de frein qui rougissent | `strain.brakes` dans la fiche du véhicule (voir plus bas) |
| Les bandes avant les virages | son `strip` dans `audio/carSounds.ts`, secousse `shake.strip` dans `view/cameraSettings.ts` |

Les bandes sont les marques `bar` de la carte. `strips.ts` dit quand un essieu passe dessus.

### Détails de la route

Tout se règle dans `src/game/roadDetails.ts`.

| Pour | Changer |
|---|---|
| L'adhérence en plus sur le revêtement rouge | `coating` : sur le sec, puis sous la pluie. La neige et la terre la cachent |
| La force d'une bande, d'un joint de pont, d'une plaque d'égout, du bord d'une réparation | `bumps`, de 0 à 1 |
| Le nombre et la taille des plaques d'égout | `covers`. Posées au hasard en ville : aucune donnée ouverte ne les situe |
| La route qui chante | `melody` : vitesse à laquelle l'air est juste, longueur d'un temps, nombre de tours. Les notes sont dans `melody.ts` |
| Les caniveaux | `gutter` : `hold` et `edge` (tenue), `speed`, `depth`, `drag`. Mettre `hold` et `edge` à 0 enlève l'effet |

Un caniveau tient la voiture quand les roues intérieures sont dedans et que l'on braque vers lui. Trop vite, ou en braquant moins,
elle en sort. Rien n'attire la voiture vers lui. Il y en a au pied des talus, là où aucune glissière ne sépare la route du talus.

La route du lac joue 静かな湖畔, comme la vraie, à 50 km/h. Plus vite, l'air est plus aigu et plus rapide.

### Miroirs, travaux et restes d'orage

- **Miroirs convexes** (`scenery/mirrors.ts`) : dehors des virages serrés et sans visibilité, et face aux rues qui débouchent en ville. Leur place est déduite : OpenStreetMap n'en connaît aucun ici. Ils plient au choc comme les panneaux. Seul le plus proche montre un vrai reflet, redessiné toutes les 0,15 s (`reflectionSettings` dans `view/Mirrors.ts`, taille de l'image par qualité dans `view/quality.ts`, aucun reflet en « Basse »).
- **Travaux** (`worksSettings` dans `clutter/settings.ts`) : une voie fermée de temps en temps, en mode libre seulement. L'autre voie reste toujours libre.
- **Après l'orage** (`stormSettings` et les météos `storm` et `afterStorm`) : branches sous les arbres, pierres au pied des pentes raides, puis brume et air calme. La route est dégagée peu à peu. `debris`, dans `weather/settings.ts`, règle la quantité.

Ces objets sont légers : ils sont hors du moteur physique, volent au choc et ne prennent qu'un peu de vitesse (`mass` et `flies` dans `clutterKinds`). Ils reviennent en place au redémarrage.

### Usure et chauffe

`src/game/strain.ts`. Dériver et tourner fort chauffe et use les pneus, freiner chauffe et use les freins. Chauds ou usés, ils tiennent et
freinent moins. Rouler droit les refroidit, plus vite sous la pluie. <kbd>Entrée</kbd> remet du neuf.

| Pour | Changer |
|---|---|
| L'effet sur la conduite | « Usure et chauffe » dans le menu. `strainLevels` donne le multiplicateur de chaque niveau (`impact`) |
| Ce que perd une voiture au niveau Léger | `strain` dans sa fiche : `hotLoss`, `wornLoss` (0.08 : 8 %), `hotFrom` |
| La vitesse de chauffe et d'usure | `heating`, `cooling`, `wear` dans la même fiche |

Chaque niveau a ses propres records.

## Lumière et heure

`src/game/lighting/settings.ts` contient tous les réglages. La date et l'heure s'affichent à l'écran ; <kbd>H</kbd> avance d'une heure.

| Pour | Changer |
|---|---|
| L'heure de départ, la vitesse du temps | `time.start`, `time.speed` (0 : temps figé) |
| Les jours qui passent à chaque minuit | `time.daysPerNight` (1 : vrai calendrier) |
| Une nuit plus ou moins sombre | `ambient` et `direct` de la première ligne de `stages` |
| Les couleurs du ciel, le brouillard, la force du soleil | la ligne de `stages` voulue (`sun` : hauteur du soleil en degrés) |
| Le moment où les lumières s'allument | `lightsOn` |

`Lighting` suit l'heure de `Clock` et place le soleil d'après la latitude de la map (`sun.ts`). `SkyDome` dessine le ciel. Ajouter
une lumière qui s'allume la nuit :

- un matériau qui brille : l'entourer de `shineAtNight(...)`, rien d'autre à faire ;
- tout autre objet : une classe avec `setNight(level)` (de 0 le jour à 1 la nuit), donnée à `lighting.add(...)` dans `Game.ts`.

## Saisons

La partie commence aujourd'hui, ou au milieu du mois choisi dans le menu. En Balade libre, <kbd>J</kbd> passe au mois suivant. La date règle
la hauteur du soleil, la durée du jour, la couleur de l'herbe et des arbres, et la météo « Selon la saison ».

`src/game/weather/seasons.ts` contient une fiche par saison :

| Pour | Changer |
|---|---|
| Les météos d'une saison | `weather` : un poids par météo (4 vient deux fois plus souvent que 2, absente : jamais) |
| La couleur de l'herbe, des arbres | `grass`, `leaves` |
| Le côté d'où vient le vent | `wind`, en degrés (0 : nord, 90 : est) |
| Le jour où la saison est la plus marquée | `peak` |
| Les feuilles mortes au sol, leur couleur | `fallen` (0 à 1 ; au-dessus de 0,5 il en tombe aussi des arbres), `litter` |
| La couleur des champs et des rizières | `field`, `paddy` |

## Végétation

`vegetation.bin` dit ce qui pousse sur chaque carré de 16 m : conifères, feuillus, bambous, verger, champ, rizière ou friche. Le générateur le
déduit des symboles de végétation de la carte officielle GSI (`scripts/build-map/vegetation.mjs`). La carte donne des points, pas des contours :
chaque carré prend le symbole le plus proche, dans la limite de `REACH`. Les limites entre deux zones sont donc approchées, à quelques dizaines de mètres.

- Arbres (`scenery/forest.ts`) : les blocs de la carte donnent la hauteur réelle des arbres sur chaque carré de 4 m, 0 là où il n'y en a pas. Clairières,
  lisières et hauteurs viennent de là ; l'espèce vient de `vegetation.bin`. La position exacte de chaque arbre est tirée au sort, toujours la même.
- Dessin des arbres (`scenery/plants/`) : `treeShapes.ts` construit dix-sept silhouettes (quatre cèdres, deux pins, sept feuillus, deux bambous, deux buissons),
  `leafPicture.ts` peint leurs feuilles par le code. Chaque arbre a en plus son orientation, sa largeur, son inclinaison et sa teinte, tirées de sa
  position. `NearTrees` montre les vraies branches près de la caméra ; plus loin, chaque arbre est une image de lui-même vue du bon côté (huit côtés,
  pris au chargement par `photographTrees`). Le passage de l'une aux autres est progressif, sur `CHANGE` mètres (`treeMaterials.ts`). Les feuillus sont nus en hiver (`bareSettings` dans `weather/seasons.ts`).
- Herbe (`plants/Grass.ts`) : de vrais brins en deux couches (`grassLayers`), plantés pendant que la caméra avance, avant d'être visibles : `fine`,
  détaillée, près d'elle, et `wide`, des touffes larges et légères, bien plus loin. Entre les plantes, le sol est vert (`undergrowth` dans `surfaceSettings.ts`). `meadow.ts` décide où et laquelle : rase dans les
  villages, basse au bord des routes, haute dans les friches, susuki par plaques, sasa et fougères sous les arbres. Elle se couche sous les roues.
- Sol (`GroundSurface`) : sillons et parcelles dans les champs, couleur de la forêt au loin, là où aucun arbre n'est dessiné.
- Carte (<kbd>M</kbd>) : les couleurs de `GROUND`, dans `src/map/relief.ts`.

| Pour changer (`forestSettings`) | Réglage |
| --- | --- |
| Le nombre d'arbres à l'hectare, par type | `groves.<type>.perHectare` |
| La part de chaque silhouette, par type de peuplement | `shapes` |
| Une silhouette d'arbre : graine, hauteur, largeur, branches | `treeShapes` dans `plants/treeShapes.ts` |
| Taille, forme et couleur des herbes | `grassSettings` dans `plants/plantSettings.ts` |
| Buissons en lisière | `bushSettings` dans le même fichier |
| Distance des vraies branches (`trees`), de l'herbe fine (`grass`) et de l'herbe au loin (`meadow`), quantité | `plantLevels` dans le même fichier (menu « Végétation ») |
| Traits d'encre, aplats et contraste | `drawings` dans `view/drawing.ts` (menu « Style du dessin ») |
| L'alignement (0 = verger bien rangé), la part de feuillus | `disorder`, `leafy` |
| Jusqu'où la forêt est complète, puis où elle s'arrête | `distance` (`full`, `thin`, `reach`) |
| La part d'arbres gardée au loin et leur largeur | `far` |
| L'écart entre les troncs et la glissière | `trunk` |
| Le dégagement devant panneaux et lampadaires | `lookout` |

Si le jeu ralentit, baisser d'abord `distance.reach`, puis `far.share`.

## Panneaux de direction

Aucune donnée ouverte ne dit où sont les panneaux bleus. Le générateur (`scripts/build-map/guides.mjs`) les déduit des routes du jeu : aux
carrefours entre routes numérotées ou longues, un panneau 100 m avant (direction, numéro de route), puis un panneau de distances 130 m après.
Les directions viennent du graphe des routes, les kilomètres sont comptés le long des routes. Leur emplacement et le choix des villes sont donc
des suppositions ; numéros et distances sont calculés.

| Pour changer | Où |
| --- | --- |
| Les destinations, de la plus importante à la moins importante | `destinations` dans `maps/<id>.json` ; `ends` : ses accès depuis les routes du jeu, `beyond` : mètres restants ensuite |
| L'écart au carrefour, la répétition, le nombre de noms | constantes en tête de `guides.mjs`, puis régénérer |
| Taille, couleur, hauteur, netteté | `guideSettings` dans `src/game/scenery/guides.ts` |
| Résistance du mât quand on le percute | `guide` dans `src/game/poles/settings.ts` |

## Petites routes et décor réel

`osm.loadSurroundings` (OpenStreetMap) et `loadLandforms` (carte officielle GSI) donnent ce qui entoure les routes, sans toucher à leur tracé.

- Carte (<kbd>M</kbd>) : petites rues, chemins, sentiers et lignes électriques en trait fin. Couleurs et zoom d'apparition : `paths` et `power` de
  `mapSettings`, dans `src/map/MapView.ts`.
- Dans le jeu, les 70 premiers mètres de chaque petite route qui touche une route du jeu (`branches.mjs`, `scenery/branches.ts`, `branchSettings`).
  C'est un dessin posé sur le sol : la voiture y roule comme sur l'herbe. Une glissière cartographiée reste fermée, une glissière déduite s'ouvre.
- Pylônes et câbles, torii, cascades, rochers des falaises : `sights.mjs` pour l'emplacement, `sightSettings` dans `scenery/sights.ts` pour l'allure.
  Les torii arrêtent la voiture. La hauteur des pylônes (selon la tension) et la forme des torii sont des tailles usuelles, pas des mesures.

## Feuilles mortes

`weather/litter.ts` regarde une fois, au chargement, quels feuillus bordent chaque point de route. Sans feuillus, pas de feuilles. La saison fait le reste.

| Pour | Changer |
|---|---|
| La quantité au milieu, sur les bords, dans les creux | `litterSettings` dans `scenery/surfaceSettings.ts` |
| L'adhérence perdue, sur feuilles sèches puis mouillées | `deadLeaves` dans la fiche du véhicule |
| Les feuilles qui tombent | `leafFallSettings` dans `view/Rain.ts` |
| Les feuilles soulevées par la voiture | `leafSettings` dans `view/Dust.ts` |

## Altitude, température et vent

Avec « Selon la saison », la température décide de ce qui tombe : pluie en bas, neige en haut, un mélange entre les deux. Elle dépend du
mois, de l'heure, des nuages, de la latitude de la map et de l'altitude. Le verglas ne tient que s'il gèle, le brouillard est plus épais
en hauteur. Une météo choisie dans le menu ou avec <kbd>P</kbd> est la même partout, et en Chrono aussi. En Balade libre, l'altitude, la
température et le vent s'affichent.

| Pour | Changer |
|---|---|
| Les températures de chaque mois, l'écart entre jour et nuit | `months`, `day` dans `weather/climate.ts` |
| Les degrés perdus en montant | `lapse` (0,0065 par mètre) |
| Le passage de la pluie à la neige | `freezing`, en °C |
| Ce que devient une météo en bas ou en haut | `mild`, `cold` de sa fiche, dans `weather/settings.ts` |
| Le brouillard selon l'altitude | `mist`, au même endroit |
| Le vent : force en vallée, en hauteur, sur les ponts, en forêt, derrière un talus | `windSettings` dans `weather/wind.ts` |
| Un vent qui tourne plus ou moins | `wanders`, en degrés |
| Le balancement des arbres | `trees`, en mètres au sommet pendant un orage |

`Weather` suit deux airs à la fois, l'un doux et l'autre glacial, et les mélange à l'altitude de la voiture. Les surfaces font le même
calcul pour chaque point (`groundAt` dans `scenery/surfaces.ts`) : d'en bas, on voit les sommets blancs.

## Météo

`src/game/weather/settings.ts` contient une fiche par météo (`kinds`). La météo se choisit dans le menu ; <kbd>P</kbd> en change en
Balade libre. « Selon la saison » tire les météos au sort, avec les poids de la saison (voir plus haut). En Chrono, la météo ne bouge pas et chaque météo a son record.

| Pour | Changer |
|---|---|
| Une route plus ou moins glissante | `grip` de la fiche (1 : comme sur le sec), pour les virages, les freins et l'accélération |
| Des roues qui patinent plus ou moins sous la pluie | `handling.traction`, dans la fiche du véhicule |
| Plus ou moins de pluie, d'eau sur la route, de nuages, de brouillard | `rain`, `wet`, `clouds`, `fog` |
| Plus ou moins de flocons, de neige au sol | `snow`, `cover` |
| L'étendue du verglas | `ice` de la fiche |
| Le verglas plus ou moins glissant | `handling.blackIce`, dans la fiche du véhicule |
| La taille des flaques | `puddles` de la fiche |
| L'aquaplaning : vitesses, adhérence perdue, freinage de l'eau | `handling.aquaplaning`, dans la fiche du véhicule |
| Le vent : pluie et neige penchées, poussée sur la voiture | `wind`, `gusts` |
| Les éclairs : nombre par minute, distance | `lightning` de la fiche, `strikes` |
| La lumière d'un éclair | `FLASH` dans `lighting/Lighting.ts` |
| Une route qui se mouille ou sèche plus vite | `settles.wetting`, `settles.drying`, en secondes |
| Une neige qui tient ou fond plus vite | `settles.snowing`, `settles.melting`, en secondes |
| La route grasse au début de la pluie | `grease` |
| La durée de chaque météo, quand elle change | `lasts`, en secondes |
| L'aspect des gouttes et des flocons | `rainSettings`, `snowfallSettings` dans `view/Rain.ts` |
| Les gerbes d'eau et de neige des roues | `spraySettings`, `powderSettings` dans `view/Dust.ts` |
| Les reflets sur la route mouillée | `wetSettings` dans `scenery/surfaceSettings.ts` |
| La couleur de la neige, et de celle tassée au milieu de la route | `snowSettings` dans `scenery/surfaceSettings.ts` |
| Les traces de roues dans la neige : longueur, largeur, force | `trackSettings` dans `view/SnowTracks.ts` |

`Weather` ne donne que des nombres. `Game` les transmet : `car.weather`, `lighting.setWeather`, `groundWeather` (toutes les surfaces et les arbres),
`Rain`, `Bolt`, `Dust` et `CarAudio`. Ajouter une météo : son nom dans `WeatherId` et sa fiche dans `kinds`. Sous un tunnel, la conduite et le son restent ceux du sec.

Les flaques se forment là où la vraie route est plate ou en creux, du côté le plus bas (`weather/puddles.ts`). La voiture et l'image
font le même calcul : `puddleAt` et `PUDDLE` (`scenery/surfaces.ts`) vont ensemble. Le verglas suit la même règle (`weather/ice.ts`, `iceAt` et `ICE`) : il prend d'abord sur les vrais ponts, à l'ombre
d'un talus au sud et dans les creux humides. `holdSnow` pose la neige sur une autre matière (arbres, toits). Le tonnerre suit l'éclair à la vitesse du son.

## Affichage et performances

<kbd>F</kbd> affiche les mesures : images par seconde, temps de chaque partie et de la carte graphique, objets dessinés.
`src/game/view/quality.ts` décrit les trois niveaux de qualité du menu : distance de vue, lissage, lampadaires qui éclairent vraiment, gouttes.

`src/game/view/settings.ts` règle ce qui est chargé et dessiné :

- `distance`, `margin` : au-delà, le relief est jeté et le décor quitte la carte graphique. Il revient quand on s'en approche.
- `details` : finesse du relief selon la distance. Au bord d'une route, il reste toujours complet.
- `chunksPerFrame`, `stride` : rythme du chargement.
- `resolution` : l'image perd un peu de netteté quand la carte graphique ne tient plus 60 images par seconde (`target`), jusqu'au dernier de
  `levels`, et la retrouve ensuite. `levels: [1]` désactive ce réglage. Rien ne change si c'est le processeur qui est en retard.

### Chargement par morceaux

La carte n'est jamais entière en mémoire : sa taille ne change donc presque rien aux images par seconde.

- **Le sol** : `scripts/build-map` le découpe en blocs d'un kilomètre (`public/maps/<id>/blocks/<n>.bin` : hauteurs et arbres, un point tous
  les 4 m), écrits seulement à moins de `SIGHT` mètres d'une route (`terrain.mjs`). `coarse.bin` donne un point tous les 16 m pour toute la
  carte : les montagnes au loin et l'écran carte s'en contentent. `src/game/blocks.ts` écrit et lit ces fichiers.
- **Le décor** (`scenery/Region.ts`) : routes, arbres, bâtiments, glissières et leurs collisions sont construits par carrés de 320 m (`PLOT`),
  les plus proches d'abord, quelques millisecondes par image, puis libérés derrière la voiture. Après une téléportation, l'image attend que
  tout ce qui se voit soit prêt.
- **Ce qui reste entier** : tracés, panneaux, lampadaires, lacs, chantiers, stations-service. C'est léger, et le jeu s'en sert partout.

| Pour changer (`regionSettings`) | Réglage |
| --- | --- |
| Jusqu'où le décor est construit avant d'être visible | `ahead` |
| Ce qui est gardé derrière la voiture | `margin` |
| La distance sans laquelle la voiture attend | `needed` |

Un nouveau décor s'ajoute dans `planDetails` ou `planSolids` (`scenery/solids.ts`) : une liste de `Plot`, chacun avec sa place et une fonction
`build` qui rend ses objets un par un.

Pour rester à 60 images par seconde :

- Un décor qui se répète passe par `scatter` (`scenery/instances.ts`) : un objet par carré de 300 m, jamais un seul pour toute la carte. `reach`
  donne la distance où il devient trop petit pour être vu.
- `view/gather.ts` réunit les morceaux voisins d'une même matière. Partager les matières entre les routes (`createRoadMaterials`).
- Le lissage des bords se fait sur l'image finie (`ScreenPass`), pas en dessinant quatre fois chaque point.
- Tous les effets sont préparés au chargement. Une nouvelle combinaison de lampes allumées doit être ajoutée à la liste, dans `Game.ts`.
- L'interface est rafraîchie 20 fois par seconde (`HUD_EVERY`, dans `composables/useGame.ts`).

Three.js ne dessine que ce qui est devant la caméra. Un décor fixe se confie à `View`, qui le sort de la scène quand il est loin ;
ce qui bouge s'ajoute à la scène.
`lighting/lightReach.ts` évite à Three.js de calculer les lampes sur les pixels qu'elles n'atteignent pas.
Les surfaces mates utilisent `MeshLambertMaterial`, moins coûteux par pixel que `MeshStandardMaterial`, à garder pour ce qui brille.

## Audio

**Bruits de la voiture** (`src/game/audio/`). De vrais enregistrements, en domaine public, dans `public/sounds/` (sources dans
`CREDITS.md`). `CarAudio` lit la voiture à chaque image et donne un `CarState` à chaque son. Ajouter un bruit : un fichier, et une
entrée dans `carSounds.ts`.

```ts
horn: { kind: 'hit', source: '/sounds/horn.ogg', volume: ({ impact }) => (impact > 10 ? 0.5 : 0), rest: 1 },
```

`kind` vaut `loop` (continu, avec `volume`, `pitch` et `lowPass` qui suivent la voiture) ou `hit` (joué une fois). Pour réagir à
autre chose, compléter `CarState`.

À très haute vitesse, les sons marqués `isMuffled` (moteur, route) s'étouffent derrière le vent (`MUFFLED` dans
`CarAudio.ts` : hertz et volume restants), qui souffle par rafales (`wind`), et un grondement grave monte (`rumble`). Le facteur `rush` est celui de la caméra.

Le moteur est dans la fiche du véhicule : `sound.recordings` liste des boucles à régime constant, accélérateur enfoncé (`on`),
relâché (`off`) ou à l'arrêt (`idle`). `engineSounds.ts` passe de l'une à l'autre selon le régime et la pédale.

**Autoradio** (`src/radio/`). <kbd>T</kbd> change de station, avec « éteinte » en fin de liste, <kbd>N</kbd> passe au morceau
suivant. Ajouter une radio : une entrée dans `stations.ts`, avec soit l'identifiant d'une playlist YouTube publique (`list=` dans son
adresse), soit l'adresse `https` du flux d'une webradio en direct (`type: 'live'`, sans morceau suivant ni titre affiché). Ajouter un autre type de source : une classe `MusicPlayer`, son type dans `StationSource`, et un `case` dans `Radio.ts`.

Aucune musique n'est stockée : le lecteur officiel de YouTube, qui doit rester visible, ou la webradio la diffuse. Il faut Internet.

## Ajouter une map

1. Sur openstreetmap.org, repérer le numéro de la route (`ref`) et les identifiants des nœuds de départ et d'arrivée.
2. Copier `maps/rokko.json` et adapter les valeurs. `bbox` est dans l'ordre sud, ouest, nord, est.
   `region` est la préfecture, écrite comme dans les fichiers de JARTIC (`gumma`, `hyogo`...).
3. Lancer `npm run build:map -- <id>`, puis `npm test`.

Le rapport affiché donne la part de relief précis (`preciseRelief`), la part de largeur officielle (`officialEdges`) et
l'écart de centrage en mètres (`offCentre`). Les routes de 1 à 8 voies et les tunnels sont acceptés.

`quality.roads` contrôle chaque route contre le LiDAR brut : `fit` est la part de la chaussée à moins de 50 cm du vrai sol,
sur la largeur des roues. `npm test` échoue sous 84 %. `moved` compte les mètres où la route a été déplacée de plus d'un
mètre, `hidden` ceux que le LiDAR ne voit pas (ponts et tunnels) et `guessed` ceux dont la hauteur est estimée, exclus du contrôle.

Le relief est corrigé à deux endroits où le LiDAR se trompe :

- sous les bâtiments (`ground.mjs`), où il laisse un plateau entouré de falaises : le sol est recalculé depuis ses abords ;
- sur les rues étroites (`road.mjs`), où il lit la terrasse voisine : aucune rue ne dépasse 25 % de pente, la marche est étalée.

### Carrefours et parkings

`pavement.mjs` fabrique une seule surface pour les coins arrondis, les parkings et leurs entrées, à la hauteur des routes
qu'elle touche. Contours : OpenStreetMap ou photo aérienne (`origin`). Places et allées : déduites, aux dimensions japonaises
de `roadStandards.ts`. `parkings`, dans le fichier de la map, corrige un parking par son identifiant OpenStreetMap ou en ajoute un :

| Clé | Effet |
|---|---|
| `outline` | Contour lu sur la photo, en `[lat, lon]` |
| `access` | Chemins d'accès, depuis la route. `[]` : l'entrée donne sur une rue absente du jeu |
| `isOpen` | On y entre sur toute la longueur de la route |
| `name` | Nom, pour un parking inconnu d'OpenStreetMap |

Réglages contre les défauts de raccord :

| Réglage | Fichier | Rôle |
| --- | --- | --- |
| `SWING` (0,4 m) | `road.mjs` | Écart permis au lissage du tracé. Plus grand : route plus tendue, moins fidèle |
| `JOINT` (25 m) | `road.mjs` | Longueur sur laquelle un bout de route est amené sur celle qu'il rejoint |
| `RAMP` (0,2) | `pavement.mjs` | Pente visée au plus pour un parking ou son entrée |
| `CORNER_SLOPE` (0,3) | `pavement.mjs` | Pente au-delà de laquelle l'angle d'un carrefour reste un talus, sauf s'il est entouré de bitume |

Les entrées dessinées par OpenStreetMap sont recalées sur la bande plate du relief, comme les routes.

Le sol d'un parking est lissé sur quelques mètres (`LEVEL`) : le relief a du bruit, pas l'asphalte. Les talus et les murs pris
dans un contour imprécis sont écartés (`STEEP`, `CLIFF`). Un test compare les secousses à celles d'une route.

### Plusieurs routes, lac et ville

`maps/haruna.json` montre la forme complète. Sans `ref`, `nodes` liste les nœuds par lesquels passe la route principale, et
`roads` les autres routes, chacune avec son nom et ses nœuds. `stages` liste les parcours de chrono, proposés un par un sur le GPS :
`start` et `finish` en latitude et longitude, `on` le nom de la route si ce n'est pas la principale. Le sens suit les deux points, même à
rebours de la route. Un parcours modifié doit changer d'`id`, car ses records portent ce nom. Sans `stages`, toute la route principale
est chronométrée. Les routes qui se touchent sont raccordées toutes seules : même hauteur, marquage et glissières ouverts au
carrefour. Les lacs et les bâtiments de la zone sont alors ajoutés d'office.

La map relie les monts Haruna et Akagi, 153 km de routes :

| Route | Longueur | De | À |
|---|---|---|---|
| Tour du lac et route 33 jusqu'à Ikaho | 17,3 km | Lac | Ikaho |
| Rues du lac, du plateau et d'Ikaho (12) | 12,1 km | | |
| Route 28, versant nord | 8,1 km | Lac | Route de Kogara |
| Route 28, versant sud-est | 9,6 km | Lac | Route 154 |
| Route 33, versant sud-ouest | 7,5 km | Lac | Route de Kogara, par le sanctuaire de Haruna |
| Route de Kogara (榛名西麓広域農道) | 17,8 km | Route 28 | Route 33, à l'ouest du lac |
| Route 126 | 10,6 km | Route 28, près du lac | Route 154 |
| Route 154 | 2,3 km | Route 126 | Route 28 |
| Route 33, vers Shibukawa | 8,2 km | Ikaho | Shibukawa |
| Route 353 | 13,8 km | Shibukawa | Pied de l'Akagi |
| Route 4, montée de l'Akagi | 16,6 km | Route 353 | Lac Ōnuma |
| Tour du lac Ōnuma (routes 70, 251 et 157) | 5,1 km | | |
| Route 16, versant d'Ōgo | 16,8 km | Lac Ōnuma | Route 353 |
| Route 353, pied de l'Akagi | 7,5 km | Route 4 | Route 16 |

Pour ajouter une route :

1. Agrandir `bbox` si elle en sort.
2. Ajouter à la fin de `roads` son nom et ses nœuds de départ et d'arrivée. Ses bouts ne rejoignent que des routes placées
   avant elle dans la liste.
3. Le chemin le plus court entre deux nœuds est suivi : ajouter un nœud au milieu s'il ne passe pas au bon endroit.
4. Facultatif : ses propres `laneWidths`, qui remplacent celles de la map.

Le relief est lu au LiDAR 1 m jusqu'à 400 m des routes (`FINE`, dans `terrain.mjs`), à 5 m au-delà. Générer Haruna et l'Akagi prend
une vingtaine de minutes et 6 Go de mémoire, plus les téléchargements la première fois. Pour un autre massif : une `bbox` de plus (`bbox`
accepte une liste de rectangles), puis ses routes. `origin` fixe le centre de la map : ne pas le changer.

Le Japon ne publie pas le LiDAR 1 m partout. Là où il manque (les montées de l'Akagi, `coarse` dans le rapport), il reste le relief à 5 m :
trop peu de points pour voir une chaussée. La route suit alors la carte officielle au 1/2 500, sans recalage ; son profil est lissé sur
`COARSE_SIGMA` mètres, et son dévers est celui d'usage pour un tel virage (`USUAL_BANK`). `fit` y vaut `null` : rien d'assez fin pour contrôler.

### Panneaux, marquage et éclairage

Les règles viennent de la police japonaise, publiées chaque mois par [JARTIC](https://www.jartic.or.jp/service/opendata/)
(「交通規制情報」, données d'octobre 2026, utilisées et modifiées le 28 décembre 2026). Chaque élément garde sa raison (`reason`).

| Élément | Réel | Déduit |
|---|---|---|
| Limite de vitesse | Valeur et tronçon | Place du poteau : au début, puis tous les 500 m |
| Stop | Position | Sens, si JARTIC ne le donne pas |
| Passage piéton | Position | Décalé de quelques mètres s'il est donné au milieu d'un carrefour |
| Ligne centrale jaune continue | Interdiction de dépasser | Ailleurs : blanche discontinue |
| Virage dangereux, flèches d'épingle | | D'après la courbure, hors des villes |
| Lampadaire | | Passages piétons, carrefours et rues bâties |

| 止まれ | Aux stops de la police | |
| Losanges ◇ (passage piéton proche) | Passages piétons de la police | À 30 et 45 m, selon la règle |
| Vitesse en jaune | Valeur et tronçon | Position : au début, puis tous les 500 m |
| Flèches de direction | Mouvements possibles au carrefour | Présence : carrefours à feux ou entre deux routes à 2 voies |
| Croix aux carrefours de ruelles, barres avant une épingle | | Présence |
| Lignes en travers de la voie, de plus en plus serrées | | Avant une épingle, après 120 m sans autre épingle |
| Bandes rouges antidérapantes | | Épingles d'au moins 25 m, dans le sens de la descente (4 % et plus) |
| Zébras | Largeur de la chaussée | Là où elle dépasse les voies d'au moins 1,6 m, hors arrêts et carrefours |
| Note ♪ et rainures de la route mélodie du lac | Tronçon (OpenStreetMap), [air joué](https://ja.wikipedia.org/wiki/%E9%9D%99%E3%81%8B%E3%81%AA%E6%B9%96%E7%95%94) | Dessin, place exacte de chaque note |

Les dessins viennent des [normes de la police](https://www.police.pref.hokkaido.lg.jp/koukai/tutatu/t-koutu/t-kou-kisei/k-kisei-r06-101.pdf).
Un nouveau marquage : son nom dans `MarkKind`, son dessin dans `groundMarks.ts`, sa place dans `marks.mjs`. Les distances sont
dans `GROUND`, de `roadStandards.ts`. Les zébras sont placés par le jeu (`scenery/zebras.ts`), réglés par `MARKING.zebra`.

La peinture s'écaille et se salit, plus vite dans les virages, aux carrefours et sous les roues : `paintSettings`, dans
`scenery/surfaceSettings.ts` (`wear` : usure, `dirt` : saleté, couleurs). L'adhérence des bandes rouges est dans `roadDetails.ts`.

Aucune donnée ouverte ne situe les lampadaires de ces routes. Les seuils sont en tête de `signs.mjs` et `lamps.mjs`.

Dans le jeu, `LIGHT`, dans `scenery/lamps.ts`, règle l'éclairage : quatre vraies lumières se déplacent vers les lampadaires
les plus proches, les autres brillent sans éclairer. Loin de tout lampadaire, elles s'éteignent et ne coûtent rien.

Pour récupérer des règles plus récentes : supprimer `data/raw/jartic-*`, puis régénérer.

### Voies et bas-côtés

`track.json` décrit chaque route mètre par mètre : nombre de voies (`lanes`), voies dans le sens du parcours (`lanesAhead`),
largeur normale d'une voie (`laneWidths`), distance entre les deux lignes de bord (`carriageways`), largeur de la route
(`halfWidths`), lignes d'arrêt (`stopLines`) et bas-côtés où l'on peut s'arrêter (`bays` : côté,
longueur, largeur, et type `lay-by`, `bus-stop` ou `parking`). Le marquage en découle : pas de ligne centrale sur une voie
ou en sens unique, et un bas-côté ne décale jamais la ligne.

Un bas-côté est un élargissement des bords officiels d'au moins 1,8 m d'un seul côté, sur au moins 10 m, hors carrefour et
hors élargissement normal d'un virage. Sans bords officiels, aucun n'est détecté.

Si OpenStreetMap se trompe sur le nombre de voies, le corriger dans `route`, en mètres depuis le départ :

```json
"lanes": [{ "from": 8270, "to": 8725, "lanes": 3 }]
```

Si toutes les cartes placent une route à côté de la vraie (une rue au pied d'un mur, par exemple), lire son milieu sur le
relief et l'ajouter à la route : `"traces": [[[lat, lon], …]]`. Les bords officiels se déplacent avec elle.

La largeur d'une voie est constante sur tout un tronçon, le reste de la chaussée devient l'accotement (`lanes.mjs`) :

- largeur officielle (`route.laneWidths`) si la chaussée mesurée la permet, sinon la plus grande largeur de la norme qui tient ;
- voies élargies dans les virages de moins de 150 m de rayon ;
- voie en plus qui apparaît sur 30 m, à partir de l'endroit où la chaussée est assez large ;
- rue à une voie : sa vraie largeur, 4 m au plus, avec des lignes de bord à partir de 3,5 m.

`route.laneWidths` donne, par nom de route et dans le sens du parcours, la largeur d'une voie par tronçon (sans `length` :
jusqu'au bout) :

```json
"laneWidths": { "Route 33": [{ "length": 1800, "width": 2.9 }, { "width": 2.75 }] }
```

Les normes (largeurs, accotements, lignes, tirets) sont toutes dans `src/game/roadStandards.ts`, lu par la génération et par
le jeu. Après un changement de largeur, relancer `npm run build:map`.

### Carte et téléportation

`M` ouvre la carte, présentée comme Google Maps, et met le jeu en pause : recherche avec suggestions, pastilles de catégories,
fiche d'un lieu avec sa vue du ciel, vignette Plan / Satellite, zoom et retour sur la voiture. `Satellite` montre le jeu lui-même,
éclairé pour être lisible. En Balade libre, « Y aller » téléporte sur un lieu ou sur n'importe quel point d'une route.
Le menu ☰ choisit les icônes affichées ; le choix est gardé d'une partie à l'autre.

| Pour changer | Où |
|---|---|
| Zooms, couleurs et largeur des routes, écart entre deux noms | `mapSettings`, dans `src/map/MapView.ts` |
| Couleurs du relief, de l'eau, des parkings | en tête de `src/map/relief.ts` |
| Une catégorie d'icônes : nom, dessin, couleur | une ligne dans `src/mapIcons.ts`, son dessin dans `src/map/glyphs.ts`, et `scripts/build-map/landmarks.mjs` si elle vient d'OpenStreetMap |
| Les pastilles en haut | `CHIPS`, dans `src/components/WorldMap.vue` |

La carte s'ouvre sans attendre : l'image du relief est calculée dans un worker pendant que l'on roule, et la carte reste en mémoire
entre deux ouvertures (`KeepAlive`). Les tracés sont allégés à 40 cm près (`precision`). La vue du ciel emploie les shaders du jeu de jour :
lui retirer une lumière ou le brouillard les ferait tous recompiler, soit plus de deux secondes d'arrêt.

Les lieux (`places`) sont les arrêts et parkings nommés d'OpenStreetMap à moins de 40 m d'une route, plus un point au milieu
des routes qui n'en ont pas. `route.places`, dans `maps/<id>.json`, donne un nom lisible à ceux qui n'ont qu'un nom local.
`route.landmarks` ajoute un lieu inconnu d'OpenStreetMap : `lat`, `lon` et les mêmes `tags` que lui. C'est le cas du
[sanctuaire de Kogara](https://www.yamareco.com/modules/yamainfo/ptinfo.php?ptid=44134).

### Bords de route

- Relief (`verges`) : sol lu sur le LiDAR à chaque mètre de route, à 0,5, 1,5, 2,5, 4 et 6 m du bord, puis raccordé au terrain
  (grille de 4 m). Il s'arrête plus tôt si une autre route est proche. 
- Une pente de plus de 56° à moins de 2,5 m du bord est dessinée en béton : le matériau est déduit, la forme est mesurée.
- Trottoirs (`sidewalks`) : bordures officielles GSI (歩道). La chaussée s'arrête à la bordure. Là où GSI ne donne que
  la bordure, les largeurs viennent des tronçons voisins. La hauteur, 15 cm, est supposée.
- Caniveaux (`gutters`) : position officielle GSI (側溝), largeur supposée.

- Matières (`scenery/surfaces.ts`, réglages dans `surfaceSettings.ts`) : herbe, feuilles mortes sous les arbres du jeu, terre puis
  roche selon la pente. Asphalte avec traces de roues, réparations, fissures, et terre qui mord sur le bord.

`roadsides` dit ce qui longe chaque côté de la route. Aucune donnée ouverte ne le donne : `roadsides.mjs` le déduit.

| | Valeurs | Règle |
|---|---|---|
| `soil` | `gravel` | Ville, arrêts, extérieur des virages de moins de 60 m de rayon, bord du lac |
| | `leaves` | Pentes hors des champs (feuilles et mousse) |
| | `grass` | Ailleurs |
| `drain` | `gutter` | Caniveau ouvert, au pied d'une pente |
| | `covered` | Caniveau à dalles et grilles, en ville |
| `wall` | `stone`, `net`, `concrete` | Là où le relief est raide : pierres en ville, grillage au-delà de 2 m, sinon béton |

Pour corriger un tronçon, dans `route` (`road` : rang de la route, 0 pour la principale ; `from` et `to` en mètres ; `side` : -1 à
gauche, 1 à droite), puis relancer `npm run build:map` :

```json
"roadsides": [{ "road": 0, "from": 1200, "to": 1350, "side": -1, "soil": "gravel", "drain": null, "wall": "stone" }]
```

L'adhérence, le freinage, le bruit et la poussière de chaque sol sont dans `SOILS` (`src/game/roadsides.ts`), le dessin de la poussière
dans `dustSettings` (`view/Dust.ts`). Un type de plus : son nom et sa ligne dans `roadsides.ts`, son dessin dans `surfaces.ts`, sa règle
dans `roadsides.mjs`. Les bandes jaunes des trottoirs sont posées en ville, sur ceux d'au moins 1,5 m.

### État de la route

Chaque route est découpée en sections, chacune dans un des six états de `src/game/roadStates.ts`. D'une section à la
suivante, toutes les valeurs passent progressivement de l'une à l'autre.

| État | Revêtement | Marquage |
| --- | --- | --- |
| `clean` | asphalte neuf, sombre | propre |
| `worn` | plus clair, quelques fissures | un peu effacé |
| `damaged` | pâle, faïencé (plaques fissurées), réparations, rares nids-de-poule | effacé à très effacé |
| `bumpy` | bosses, quelques nids-de-poule, trous rebouchés | effacé par endroits, absent dans les trous |
| `earthy` | terre et cailloux sur l'asphalte | recouvert par endroits |
| `dirt` | terre, ornières, herbe au milieu | absent |

Aucune donnée ouverte ne donne l'état réel du revêtement : il est **déduit**. Une route étroite, en forêt, en altitude
ou humide est moins bien entretenue qu'une route large ou en ville. Le tirage est le même à chaque partie. Un chemin de
terre n'apparaît que hors des villes, à moins de 4,6 m entre les lignes. Carrefours et tunnels restent en état normal.

La voiture ressent ce qui est dessiné : adhérence, bosses et trous sous chaque roue, poussière, bruit de la terre, choc
sourd dans un nid-de-poule.

| Réglage | Fichier | Effet |
| --- | --- | --- |
| `roadStates.<état>.odds` | `roadStates.ts` | fréquence, sur une route entretenue puis négligée (0 : jamais) |
| `roadStates.<état>.length` | `roadStates.ts` | longueur des sections, en mètres |
| `roadStates.<état>.wear`, `holes`, `bumps`, `dirt`, `paint`, `skids` | `roadStates.ts` | aspect, trous, bosses, terre, usure du marquage, traces de pneus |
| `roadStates.<état>.grip` | `roadStates.ts` | part d'adhérence gardée |
| `roadStateSettings.blend` | `roadStates.ts` | longueur des transitions, en mètres |
| `reliefSettings` | `scenery/surfaceSettings.ts` | `share` : nombre de trous ; `radius` : taille ; `depth` : profondeur ressentie ; `bump` : hauteur des bosses |
| `asphaltSettings.crack` | `scenery/surfaceSettings.ts` | force des fissures |
| `rubberSettings` | `scenery/surfaceSettings.ts` | traces de pneus dans les virages et avant les arrêts |
| `shake.road` | `view/cameraSettings.ts` | tremblement de la caméra sur route abîmée |

Pour ajouter un état : son nom dans `RoadStateId` et une ligne dans `roadStates`.

### Glissières

`rails` donne chaque glissière : début, fin, côté, et sa raison d'être (`reason`), dans cet ordre de priorité :

1. `mapped` : présente dans OpenStreetMap (`barrier=guard_rail`). Si un seul côté est cartographié, l'autre n'en a pas.
2. `bridge`, `tunnel` : sur les ponts et à l'approche des tunnels.
3. `drop`, `bend` : seulement là où la carte ne dit rien. Vide d'au moins 2 m à moins de 10 m du bord, ou extérieur d'un
   virage de moins de 50 m de rayon avec un vide d'au moins 0,5 m, mesurés sur le LiDAR. Réglé sur 7,5 km cartographiés de
   Haruna, où cette règle donne la même réponse que la carte dans 85 % des cas.

Sans glissière, la voiture peut quitter la route. `inner` signale une glissière placée entre les voies
et un bas-côté.

`kind` donne son type. OpenStreetMap ne le dit pas, `chooseKinds` (`rails.mjs`) le déduit : `parapet` sur les ponts, `concrete` à
l'approche des tunnels et à l'extérieur des épingles au-dessus d'un grand vide, `pipe` en ville, `cable` là où la route
tourne à peine sur 60 m au moins et au bord du lac, `beam` ailleurs et partout où la glissière est cartographiée. Pour corriger un tronçon, ajouter
`"rail": "cable"` à une ligne de `roadsides` (voir plus haut) : le type change, pas l'emplacement.

`delineators` : quelques bornes réfléchissantes, à l'extérieur des virages de moins de 40 m de rayon, là où il n'y a ni glissière, ni
mur, ni ville. Une tous les 25 m au plus (`POSTS`, dans `rails.mjs`).

### Tunnels

Position et longueur viennent d'OpenStreetMap, l'altitude est une ligne droite entre les deux entrées. La largeur et la
hauteur libre viennent des balises `width` et `maxheight` si elles existent. Sinon, la largeur est celle de la route à
l'extérieur et la hauteur libre est de 4,5 m, la valeur réglementaire au Japon. Pour donner les vraies dimensions d'un
tunnel, les ajouter dans `route`, avec l'identifiant OpenStreetMap du tronçon (`way`) :

```json
"tunnels": { "197660765": { "width": 7, "clearance": 4.5 } }
```

Pour un autre pays, créer `scripts/build-map/sources/<pays>.mjs` avec les mêmes exports que `japan.mjs` :
`elevation`, `loadRoadLines`, `loadBuildingLines` et `credit`.

## Données

- Route : © contributeurs OpenStreetMap, licence ODbL.
- Relief : tuiles d'altitude de la Geospatial Information Authority of Japan (地理院タイル), modifiées :
  rééchantillonnées à 4 m, plus fines au bord des routes, et abaissées sous la chaussée (5 cm au moins).
- Largeur et centrage : bords de route officiels de la carte de base GSI (基盤地図情報, 1/2 500). Là où ils
  manquent (plateau, versant nord de la route 28, moitié de la route de Kogara), la largeur vient du LiDAR (à 1 m près environ).
- Position : là où la carte officielle contredit le LiDAR, la route est déplacée (7 m au plus par passage) sur la bande plate
  la plus proche. La largeur officielle est gardée. Une ligne droite reste droite : le déplacement y est très étalé.
- Petits ponts absents d'OpenStreetMap : reconnus au creux court du relief, et franchis en ligne droite. Un creux de 15 cm
  suffit là où GSI montre un cours d'eau, 70 cm ailleurs. Le rapport (`bridges`) dit ce qui confirme chaque pont.
- Ruisseaux : tracé officiel GSI (水涯線, 一条河川) à moins de 60 m des routes, hauteur du LiDAR. Ils passent sous les ponts.
- Ponts (`bridges`) : un tablier entre deux culées, là où le sol passe à plus de 1 m sous la route (25 cm pour un pont
  cartographié). `bed` donne la hauteur du sol dessous. Sinon c'est une buse : la route reste posée sur le sol. L'épaisseur
  du tablier est estimée d'après la longueur, aucune donnée ouverte ne la donne. Rendu : `scenery/bridges.ts`.
- Dévers et altitude : mesurés sur le LiDAR 1 m, sans compter les murs et fossés.
- Nombre de voies : OpenStreetMap, corrigé à trois endroits de Haruna d'après les photos aériennes GSI. Si les données ne
  disent pas quel côté a la voie en plus : supposé côté montée.
- Largeur des voies des routes 28, 33, 126, 154, 155 (Haruna) et 16 (Rokko) : recensement routier 2021 du ministère japonais
  ([MLIT](https://www.mlit.go.jp/road/census/r3/)), chaussée divisée par le nombre de voies. Ailleurs : déduite de la chaussée.
- Tirets et épaisseur des lignes : [norme de 1974](https://www.mlit.go.jp/road/sign/kijyun/pdf/19741226kukakusenn.pdf).
  Supposés : ligne d'arrêt de 45 cm, tirets le long des arrêts, longueur d'apparition d'une voie.
- Petites rues sans nombre de voies connu : 2 voies à partir de 5,5 m de large, sinon 1.
- Arbres : hauteur de la canopée de Meta et WRI (CHMv2, CC BY 4.0, images Vantor), 1 m par pixel, estimée depuis l'espace. Les images ont
  plusieurs années : une coupe récente n'y est pas. Trop lisse pour compter les arbres : leur nombre à l'hectare est une moyenne par type,
  relevée sur les photos aériennes GSI de la route 33, à un quart près.
- Lac : contour approché d'OpenStreetMap, rive précisée par le relief GSI (à 4 m près). La profondeur est inventée.
- Bâtiments : contours officiels GSI, complétés par OpenStreetMap. Nombre d'étages : OpenStreetMap quand il existe (rare),
  sinon estimé. Couleurs, fenêtres et toits inventés.
- Carrefours, arrêts de bus et parkings : OpenStreetMap.
- Glissières : OpenStreetMap, sinon déduites du relief (voir plus haut). Leur type, leur aspect, les bornes réfléchissantes, le marquage, les matières du sol et la forêt sont inventés.
