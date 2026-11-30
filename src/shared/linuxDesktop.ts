// Ярлык Kadro в меню приложений Linux для AppImage: AppImage — просто файл, сам в меню не попадает. При запуске
// Kadro кладёт ярлык в ~/.local/share/applications (и обновляет путь, если файл переложили).

/** Аргумент строки Exec по спецификации freedesktop: в кавычках, с экранированием " ` $ \. */
export function execArg(s: string): string {
  return /[\s"'`$\\<>|&;()*?#~=%]/.test(s) ? `"${s.replace(/(["`$\\])/g, '\\$1')}"` : s;
}

export const MEDIA_MIME = [
  'video/mp4', 'video/quicktime', 'video/x-m4v', 'video/x-matroska', 'video/webm', 'video/x-msvideo', 'video/x-ms-wmv',
  'video/x-flv', 'video/mp2t', 'video/mpeg', 'video/3gpp', 'application/mxf',
  'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp', 'image/heic', 'image/tiff',
  'audio/mpeg', 'audio/x-wav', 'audio/wav', 'audio/mp4', 'audio/aac', 'audio/ogg', 'audio/opus', 'audio/flac',
];

/** Текст .desktop для AppImage по пути к нему и к значку. */
export function appImageEntry(appImage: string, icon: string): string {
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Kadro',
    'GenericName=Video Editor',
    'GenericName[ru]=Видеоредактор', // i18n-data
    'Comment=Free video editor with local AI',
    'Comment[ru]=Бесплатный видеоредактор с ИИ на компьютере', // i18n-data
    `Exec=${execArg(appImage)} %F`,
    `TryExec=${appImage}`,
    `Icon=${icon}`,
    'Terminal=false',
    'StartupNotify=true',
    'StartupWMClass=Kadro',
    'Categories=AudioVideo;Video;AudioVideoEditing;',
    'Keywords=video;editor;captions;subtitles;shorts;монтаж;видео;субтитры;', // i18n-data
    `MimeType=${MEDIA_MIME.join(';')};`,
    '',
  ].join('\n');
}
