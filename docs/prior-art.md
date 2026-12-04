# Prior art

No existing open-source desktop app does all of this. Each project below solves one piece, so borrow from each rather than forking one.

| Project | What it is | What to take from it |
| --- | --- | --- |
| [MyScrollr](https://github.com/doughknee/myscrollr) | Desktop + Chrome scrolling ticker: sports, stocks, crypto, fantasy, clock, weather | The closest competitor. Study its ticker chips and catalog UX. Check its license before borrowing code. |
| [ChuckBuilds/LEDMatrix](https://github.com/ChuckBuilds/LEDMatrix) | Raspberry Pi LED board: sports, odds ticker, stocks, weather, clocks | Model for the module list and on/off config, a display controller with one manager per feature, and its newer plugin system |
| [led-ticker](https://pypi.org/project/led-ticker-stocks/) | Python LED ticker where each widget is a pip package | Model for third-party plugins: a `type` string plus options in a playlist config, and a shared quote cache |
| [robbydyer/sports](https://github.com/robbydyer/sports) | Go LED-matrix "boards" for NHL, MLB, NFL, NBA, stocks, odds | Live game layouts (MLB baserunners, outs, count) and odds overlaid on a game card |
| [mlb-led-scoreboard](https://github.com/MLB-LED-Scoreboard/mlb-led-scoreboard) and [nhl-led-scoreboard](https://github.com/riffnshred/nhl-led-scoreboard) | The original Pi scoreboard projects | Pixel layouts for small grids, pregame / live / final states, team colors |
| [LED AppBar](https://www.producthunt.com/products/led-appbar) | Windows, MIT: LED ticker docked as a real Windows AppBar | How to reserve a screen edge on Windows (`SHAppBarMessage`) |
| [TICKR](https://launchpad.net/tickr) | GTK RSS ticker for Linux and Windows | RSS/OPML import, mouse-wheel speed control, click a headline to open it |
| [Übersicht](https://github.com/felixhageloh/uebersicht) | Mac desktop widgets written as small web apps | The "drop a file in a folder and it hot-reloads" plugin experience |
| [MenuScores](https://github.com/daniyalmaster693/MenuScores) | GPL-3.0 Mac menu-bar scores app (Swift) | How ESPN game data is parsed into live states. Notifications for game start and score changes. |

Naming: TICKR's original site is open-tickr.net. Check GitHub, npm and domain availability for "Open Ticker" before you commit; "OpenTicker" or "Marquee" are fallbacks.
