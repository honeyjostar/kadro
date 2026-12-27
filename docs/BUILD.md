# Сборка Kadro из исходников

## Что внутри

| Часть | Технологии |
|---|---|
| Окно и интерфейс | Electron 44, React 19, TypeScript, Vite, zustand |
| Превью | Canvas 2D + WebGL2 (хромакей, цветовые таблицы), видео и звук — элементы `<video>`/`<audio>` + Web Audio |
| Экспорт и обработка | FFmpeg (граф фильтров строится в `src/shared/exportGraph.ts`) |
| ИИ | sherpa-onnx (речь, озвучка, детектор речи), ONNX Runtime (удаление фона, слежение за человеком), RNNoise (шум) |
| Тесты | Vitest (модули и FFmpeg), Playwright (всё приложение целиком) |

```
src/
  main/        процесс Electron: файлы, FFmpeg, экспорт, ИИ-задачи, модели
  worker/      отдельные процессы для ИИ (речь и картинка — раздельно)
  preload/     мост между окном и main
  renderer/    интерфейс (components/), превью (engine/), действия (actions.ts), состояние (store.ts)
  shared/      общая логика: таймлайн, анимация, цвет, эффекты, переходы, шаблоны, граф экспорта
tests/
  unit/        чистая логика
  integration/ экспорт и обработка через настоящий FFmpeg, сверка пикселей и звука
  e2e/         запуск программы, клики по интерфейсу, сравнение кадра плеера с кадром экспорта
scripts/       сборка main, установщик для Windows, загрузка моделей
```

Главное правило проекта: **плеер и экспорт считают картинку по одним и тем же формулам** (`src/shared/*`), а e2e-тесты сравнивают кадр плеера с кадром готового файла.

## Запуск для разработки

Нужно: **Node.js 22**, **FFmpeg 6.1 или новее** в `PATH` (либо пути в переменных `KADRO_FFMPEG` и `KADRO_FFPROBE`).

```bash
git clone https://github.com/honeyjostar/kadro.git
cd kadro
npm ci
npm run dev          # сборка и запуск
```

На Windows FFmpeg удобно поставить так: `winget install Gyan.FFmpeg` (или скачать сборку BtbN и прописать `KADRO_FFMPEG`).

Полезные переменные окружения:

| Переменная | Зачем |
|---|---|
| `KADRO_FFMPEG`, `KADRO_FFPROBE` | свой FFmpeg |
| `KADRO_DATA` | папка данных вместо `~/.kadro` (черновик, кэш, модели) |
| `KADRO_MODELS` | папка моделей ИИ |
| `KADRO_AI_MIRROR` | откуда качать модели распознавания и голоса вместо релиза `ai-models` (автотесты; `KADRO_AI_MIRROR_ONLY=1` — без запасного источника) |
| `KADRO_TEST_HW` | подставное «железо» (JSON или путь к JSON): видеокарты и итог проверки кодировщиков — для тестов окна «Компьютер» |
| `KADRO_MULTI=1` | разрешить несколько окон программы (для тестов) |
| `ONNXRUNTIME_NODE_INSTALL=skip` | при `npm ci` не качать CUDA-версию ONNX Runtime (она не нужна) |

## Тесты

```bash
npm run typecheck
npm run test:unit                 # логика, секунды
npm test                          # + интеграционные с FFmpeg (несколько минут)
npm run models                    # скачать модели ИИ для тестов речи и озвучки (~730 МБ)
npx playwright test               # всё приложение (на Linux — через xvfb-run)
```

- Тесты речи и озвучки пропускаются, пока не скачаны модели (`npm run models`).
- Тесты удаления фона, стабилизации, автокадрирования и ретуши нужна фотография человека в полный рост: `KADRO_TEST_PERSON=путь/к/фото.jpg`. Без неё эти тесты пропускаются (чужие фото в репозиторий не кладём).
- `KADRO_SWIFTSHADER=1 npx playwright test` — то же на программной видеокарте (проверяет WebGL-путь превью).
- На Linux: `xvfb-run -a npx playwright test`.

## Примерка переходов

Выполни `npm run transitions:lab` из корня проекта и открой `release/Kadro Transitions/Primerka.html` в браузере с WebGL.
Страница работает без сервера. Для неё используются те же шейдеры, что и в редакторе, и четыре видео из `resources/demo`.
Выбери два файла на компьютере, переключай переходы клавишами **1–3**, сверяй с обычной склейкой клавишей **0**.
Настроенный переход можно сохранить как файл `.glsl` и перетащить в Kadro. Длительность задаётся отдельно на стыке.
Исходные плагины для Kadro 1.2 появятся в подпапке `transitions`.

## Демо-ролики и превью шаблонов

Всё в `resources/demo` и `resources/templates` сделано кодом, без чужих файлов, и идёт в установщик:

```bash
node scripts/make-demo.mjs              # 7 сцен (scripts/demo-scenes.js) + демо-бит → resources/demo
npm run build
KADRO_MAKE_PREVIEWS=1 xvfb-run -a npx playwright test previews   # демо-ролик и превью каждого шаблона
```

Превью собираются в самом Kadro: шаблон на демо-видео → экспорт → сжатие (`tests/e2e/previews.spec.ts`).
Один шаблон: `KADRO_MAKE_PREVIEWS=trip,reel …`. После правки шаблона в `src/shared/templates.ts` его превью нужно пересобрать.

## Картинки для README

Для записи демонстрации автомонтажа и снимков редактора запусти тест `readme`.

```bash
npm run build
KADRO_README=/tmp/readme xvfb-run -a npx playwright test readme   # кадры гифки (tour/) и снимки *.png
(cd /tmp/readme/tour && ffmpeg -f concat -safe 0 -i list.txt \
  -vf "fps=12,scale=960:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=192:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle" demo.gif)
```

В `tour/frames.json` — время каждого кадра и отметки начала и конца сборки авто-ролика: этот отрезок в гифке
удобно ускорить (в `docs/demo.gif` — в 5 раз).

Чтобы обновить обложки, кнопки загрузки и примеры эффектов в `docs/brand/`, запусти `node scripts/make-banner.mjs` из корня проекта. Скрипт использует `scripts/banner.html`, `docs/brand/powder.png`, логотип и кадры из `site/assets/`. Если Chromium установлен в другом месте, укажи путь к исполняемому файлу в переменной `CHROMIUM`.

## Установщик для Windows

Собирается на Linux (или в WSL). Нужны `nsis` и `unzip`:

```bash
sudo apt-get install -y nsis unzip
npm ci && npm run build
EV=$(node -p "require('electron/package.json').version")
curl -fL -o electron-win.zip "https://github.com/electron/electron/releases/download/v${EV}/electron-v${EV}-win32-x64.zip"
curl -fL -o ffmpeg-win.zip "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-n8.1-latest-win64-gpl-shared-8.1.zip"
node scripts/pack-win.mjs --electron electron-win.zip --ffmpeg ffmpeg-win.zip
```

Результат — `release/Kadro-Setup-<версия>.exe` (около 315 МБ) и папка `release/win-unpacked` с готовой программой.

FFmpeg — стабильная ветка 8.1, а не `master`: в сборках `master` кодировщик NVENC собран под новейший NVIDIA Video Codec SDK
и требует драйвер 610+, а 8.1 — драйвер 570+. Кодировщики видеокарт (NVENC, AMF, Quick Sync, Media Foundation) Kadro
проверяет пробным кодированием при запуске (`src/main/hardware.ts`), причины отказа разбирает `src/shared/hw.ts`.
Скрипт сам подкладывает Windows-версии нативных модулей (sherpa-onnx, ONNX Runtime), FFmpeg, встроенные модели, значок и лицензии.
Оформление установщика — картинки `resources/installer/wizard.bmp` (боковая панель) и `header.bmp` (шапка); их рисует `node scripts/make-installer-art.mjs` (HTML со шрифтами Kadro → снимок в 2× → BMP).

## Kadro для Linux

AppImage (запускается на любом дистрибутиве и обновляется сам) и `.deb` (Ubuntu, Debian, Mint, Pop!_OS — с
настоящей песочницей Chromium через setuid-помощника `chrome-sandbox`, как у Chrome и VS Code):

```bash
sudo apt-get install -y unzip xz-utils
npm ci && npm run build
EV=$(node -p "require('electron/package.json').version")
curl -fL -o electron-linux.zip "https://github.com/electron/electron/releases/download/v${EV}/electron-v${EV}-linux-x64.zip"
curl -fL -o ffmpeg-linux.tar.xz "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-n8.1-latest-linux64-gpl-shared-8.1.tar.xz"
curl -fL -o appimagetool "https://github.com/AppImage/appimagetool/releases/download/1.9.1/appimagetool-x86_64.AppImage" && chmod +x appimagetool
node scripts/pack-linux.mjs --electron electron-linux.zip --ffmpeg ffmpeg-linux.tar.xz --appimagetool ./appimagetool
xvfb-run -a node scripts/smoke-linux.mjs   # запускается ли собранная программа
```

Результат — `release/Kadro-x86_64.AppImage` и `release/Kadro-amd64.deb` (около 450 МБ каждый) и папка `release/linux-unpacked`.
Имена без номера версии, поэтому ссылка `releases/latest/download/Kadro-x86_64.AppImage` всегда ведёт на последний выпуск.
FFmpeg — сборка BtbN с библиотеками: `resources/bin/ffmpeg` ищет их в `resources/lib` (`$ORIGIN/../lib`).
Внутри AppImage setuid-помощник не работает, поэтому `AppRun` запускает Kadro без песочницы Chromium только там,
где закрыты пространства имён пользователя (Ubuntu 24.04+ с AppArmor) — иначе Electron не стартует вовсе.
Ярлык AppImage в меню приложений Kadro кладёт сам при запуске (`~/.local/share/applications/kadro-appimage.desktop`,
`src/main/linuxDesktop.ts`; переложили файл — путь обновится; если стоит .deb — не дублирует).
Обновление AppImage: Kadro качает новый файл, сверяет SHA-256 по `SHA256SUMS.txt` и ставит его на место своего
(`$APPIMAGE`), затем перезапускается. `.deb` открывает страницу релиза.

В релизе Linux-файлы собирает задача `linux` в `.github/workflows/release.yml` — после Windows-сборки (тесты уже прошли,
релиз уже создан): прикладывает AppImage и `.deb` и дописывает их суммы в `SHA256SUMS.txt`.

## Выпуск новой версии

1. Поменяй `version` в `package.json` и опиши изменения в `docs/RELEASE_NOTES.md`. Обнови ссылки на загрузки, номер версии и размеры файлов в `README.md`, `README.en.md` и `docs/RELEASE_NOTES.md`.
2. Закоммить и отправь в `master`: `git commit -am "Версия 0.4.0" && git push`.
3. GitHub Actions (`.github/workflows/release.yml`) увидит новую версию, прогонит тесты, соберёт установщик и zip на своих серверах и сам создаст релиз `v0.4.0` (15–20 минут). Если релиз уже есть, процесс обновит его описание из `docs/RELEASE_NOTES.md`. Для правок только в оформлении можно добавить `[skip ci]` в сообщение коммита, чтобы пропустить запуск.

Можно и вручную: опубликовать релиз в интерфейсе GitHub или отправить тег `vX.Y.Z` — файлы приложатся к нему.

К релизу прикладывается `SHA256SUMS.txt`: по нему установленный Kadro проверяет скачанное обновление
(`src/main/updater.ts`) и запускает установщик с ключом `/UPDATE` — без приветствия и выбора папки, только
полоска установки, затем новый Kadro открывается сам.

### Модели перевода и каталог плагинов

- Модели перевода OPUS-MT лежат в релизе `translate-models` (не «последний» — автообновление его не видит).
  Их кладёт туда workflow `.github/workflows/models-mirror.yml` (ветка `mirror-models`): скачивает ONNX-версии
  с Hugging Face и пишет `manifest.json` с размерами и SHA-256. Чтобы добавить направление — допиши пару в список
  в workflow и отправь ветку `mirror-models`.
- Каталог плагинов — папка `community-plugins/`. После правки или добавления шейдера: `npm run plugins:index`
  (пересобирает `index.json`), тест `tests/unit/pluginCatalog.test.ts` проверяет, что список совпадает с файлами.

## Как устроено коротко

![Схема: проект, превью, экспорт и общие формулы](brand/architecture.png)

- **Проект** — JSON (`src/shared/types.ts`): дорожки, клипы, ссылки на файлы. Все правки — чистые функции в `src/shared/timeline.ts`, история отмены — снимки проекта.
- **Превью** (`src/renderer/engine/preview.ts`) каждый кадр рисует слои на canvas; цвет — SVG-фильтр, кривые/HSL/LUT — 3D-таблица (WebGL2 или процессор), эффекты — `effectsPreview.ts`.
- **Экспорт** (`src/shared/exportGraph.ts`) превращает проект в граф фильтров FFmpeg; текст рисуется теми же функциями, что в превью, и подаётся в FFmpeg кадрами PNG.
- **ИИ-задачи** выполняются в отдельных процессах (`src/worker`), чтобы окно не подвисало; тяжёлые результаты (без фона, стабилизация, ретушь, реверс) — отдельные файлы, которые и плеер, и экспорт берут одинаково.


## Веб-установщик

`node scripts/pack-web-setup.mjs` собирает `release/Kadro-Web-Setup.exe` (~600 КБ) — своё тёмное окно с маскотом на
.NET Framework 4, который есть в каждой Windows 10/11 (`installer/web/Setup.cs`; нужны `mcs` из пакета `mono-mcs` с
`libmono-system-windows-forms4.0-cil` и `windres` из `binutils-mingw-w64-x86-64`). Всё окно рисуется само: шрифты Kadro
(Onest и Unbounded — `resources/installer/fonts`, `scripts/make-installer-fonts.py`), позы маскота (`resources/mascot`,
`scripts/make-mascot.py` режет их из листа) и значки lucide (`scripts/lucide-flatten.mjs` превращает их в ломаные).
Страницы: язык Kadro → «О тебе» (уровень, что монтируешь, откуда узнал — чипы с иконками; у тех, кто Kadro уже запускал,
этой страницы нет) → скачивание последнего `Kadro-Setup-*.exe` из релизов GitHub со сверкой SHA-256 по `SHA256SUMS.txt`
того же релиза и советами, пока ждёшь → тихая установка (`/S`) → Kadro открывается сам. Язык и ответы записываются
в `%USERPROFILE%\.kadro\settings.json`, только если Kadro тут ещё не запускали (как страница `scripts/installer-about.mjs`
в полном установщике). Всегда берёт последний релиз, поэтому собирать его заново к каждому выпуску не обязательно,
но релизная сборка делает это сама.

Проверка на Linux: `bash scripts/test-web-setup.sh` (mono, xvfb, xdotool, imagemagick) — то же окно в mono, «релиз»
на 127.0.0.1: новичок проходит всё с клавиатуры, битый файл даёт ошибку. Снимки страниц без окна:
`node scripts/pack-web-setup.mjs --test`, затем `mono release/web-setup/Kadro-Web-Setup-test.exe --shot about about.png ru`.
Полный установщик (NSIS) посмотреть в wine64: `node scripts/pack-win.mjs --preview` — 64-битная пустышка с теми же
страницами (`release/Kadro-Setup-preview.exe`); картинки его страниц — `node scripts/make-installer-art.mjs`.
