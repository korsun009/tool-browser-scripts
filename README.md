# Экспорт расшифровки YouTube v3

Независимый проект, выделенный из [исходного набора](https://github.com/korsun009/youtube-export-bookmarklets), commit c2dce844bbcf60d2699930e501127f07e6b889fb. Старые версии сохранены в исходном репозитории.

## Установка

Откройте [bookmarklet](youtube-transcript-subtitle-exporter-v3/youtube-transcript-subtitle-bookmarklet-v3.txt), скопируйте полное содержимое в URL новой закладки браузера. Откройте видео YouTube и нажмите закладку. Для DevTools Snippet используйте [исходник](youtube-transcript-subtitle-exporter-v3/youtube-transcript-subtitle-exporter-v3.js). Полная инструкция и ограничения: [руководство](youtube-transcript-subtitle-exporter-v3/youtube-transcript-subtitle-exporter-v3-readme.txt).

## Состояние закладки на 28.10.2026

Точная закладка Vivaldi сохранена в `installed/bookmarklet.txt`, декодированный исходник — в `installed/installed-source.js`. Её исполняемое тело полностью совпало с локальной сборкой v3.

## Проверки

Нужен Node.js 20 или новее, внешних зависимостей нет. Запустите `npm run verify` для тестов и воспроизводимой сборки. Тесты проверяют обработку данных и ошибки на синтетических примерах; реальный экспорт в браузере при выделении проекта не запускался.

В репозитории только код, документация и тесты. Ключи API и экспортированные пользовательские данные не включены.
