# Offline PDF export

The service worker caches these resources with the app. The browser executes the scripts on the first direct PDF download. No CDN or external conversion service is required.

| File | npm package | Source in package | License |
| --- | --- | --- | --- |
| pdfkit.js | [pdfkit 0.21.0](https://github.com/foliojs/pdfkit) | js/pdfkit.standalone.js | [MIT](pdfkit-LICENSE.txt) |
| svg-to-pdfkit.js | [svg-to-pdfkit 0.1.8](https://github.com/alafr/SVG-to-PDFKit) | source.js | [MIT](svg-to-pdfkit-LICENSE.txt) |
| fonts.js (Inter) | @expo-google-fonts/inter 0.4.3 | Inter_400Regular.ttf and Inter_600SemiBold.ttf | [SIL OFL 1.1](Inter-OFL.txt) |
| fonts.js (Roboto Mono) | @expo-google-fonts/roboto-mono 0.4.2 | RobotoMono_400Regular.ttf and RobotoMono_600SemiBold.ttf | [SIL OFL 1.1](RobotoMono-OFL.txt) |

The font script stores the original TTF bytes as Base64 so local file URLs work without fetch. Each font family has a regular key and a key with the suffix Bold for the semibold face. PDFKit embeds subsets for the text used in each document.
