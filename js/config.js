/* UML Studio yapılandırması.
   Google Drive senkronu için Google Cloud'da oluşturduğunuz OAuth "Web uygulaması" Client ID'sini buraya yazın.
   (Client ID gizli bir bilgi değildir; GitHub'a yüklenmesinde sakınca yoktur.)
   Ayrıntılar: README.md -> "Google Drive kurulumu" */
window.UMLSTUDIO_CONFIG = {
  googleClientId: '906506928973-37ac0d20si1fp0c0h273j8o1pipu3jeb.apps.googleusercontent.com',
  // Cloudflare Worker URL for encrypted short sharing links (set after deploying shortener/).
  shareApiUrl: 'https://uml-studio-short-links.yunusogluyaviz-1d3.workers.dev',
};
