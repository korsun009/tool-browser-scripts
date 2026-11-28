# Проверка и исправления ревью 1.0.1

Проверки выполнены в отдельном headless Chromium на синтетических страницах; профиль и закладки пользователя не менялись.

- Исходная 1.0.0: воспроизведены невидимые checkbox под CSS сайта, неограниченный Infinity в настройках, склеивание inline слов и потеря code/list пробелов, чувствительное password поле, active content в HTML template. `evidence/red.txt`.
- PNG: baseline сохранял root вместо выбранной вложенной области; surface monitor не отклонялся до создания video. `evidence/png-red.txt`.
- Ревью: исправлены pre blank lines внутри списков, literal Markdown, raster data URL canvas, trailing newline fenced code, unsafe-link spaces, mobile390 overflow, rowspan/colspan и CSS inline formatting. Отдельные red-логи в evidence.
- Области ниже первого экрана перечисляются; выбранная область хранится ссылкой Element на время запуска, чтобы preload не переназначил её индекс.
- В частичном all-export ошибка одной области оставляет предыдущие PNG и позволяет пройти остальные. Manifest сообщает partial и warnings.
- PNG root geometry проверена в standards и quirks mode. Для sticky заголовка ниже fold применяется скрытие только после полного попадания его прямоугольника в реально записанный фрагмент. Перекрывающиеся крайние tiles записывают только новые пиксели; уже снятый заголовок не стирается. Red: sticky-red, overlap-red; green входит в общую suite.
- Отмена, неверный aspect и ended track возвращают scroll и inline smooth. Функциональный тест nested2D проверяет пиксели цветов, размеры и exact scroll position.

Ограничения: системный picker не автоматизирован; синтетический tab stream проверяет алгоритм screenshot→video→canvas. Непомещающиеся или обрезанные родителями внутренние области дают явную ошибку. Virtualized DOM, cross-origin iframe и closed shadow DOM невозможно восстановить обычным букмарклетом. Подробности в README.
