// Neuigkeiten für das Fenster „Neu in Fangpunkt“ – neuester Eintrag zuerst. Bei jeder für Nutzer sichtbaren neuen
// Funktion einen Eintrag ergänzen (CLAUDE.md). ID = Datum der Veröffentlichung (JJJJ-MM-TT, am selben Tag -2 usw.).
import type { ChangelogEntry } from '../domain/whatsNew';

export const CHANGELOG: readonly ChangelogEntry[] = [
  {
    id: '2026-12-31-24',
    title: 'Fotos direkt auswählen',
    items: [
      'Bild hochladen: In der App öffnet sich sofort deine Fotomediathek, ohne Zwischenmenü – auch mehrere Fotos auf einmal.',
    ],
  },
  {
    id: '2026-12-31-23',
    title: 'Angelkalender mit Beißprognose',
    items: [
      'Monat: Tage sind nach der Beißprognose eingefärbt (günstig, mittel, schwierig) – für die nächsten Tage, die die Vorhersage abdeckt.',
      'Tag antippen: Ein Blatt zeigt Prognose, Sonnenzeiten, Mondphase und deine Termine.',
    ],
  },
  {
    id: '2026-12-31-22',
    title: 'Neues Wetter-Design',
    items: [
      'Oben: Die Beißprognose steht als Ring neben dem aktuellen Wetter, Luftdruck, Wind und Luftfeuchte darunter als Kacheln.',
      'Niederschlag: Balken für jede der nächsten 24 Stunden, mit Summe und Satz wie „Regen von 04 bis 09 Uhr, danach trocken“.',
    ],
  },
  {
    id: '2026-12-31-21',
    title: 'Personen markieren',
    items: [
      'Beitrag: In „Personen markieren“ das Foto antippen und eine Person wählen – möglich bei Personen, die dir folgen und denen du folgst.',
      'Markiert: Die Person bekommt eine Mitteilung, auch auf dem Sperrbildschirm.',
      'Profil: Im Reiter „Markiert“ stehen Beiträge, in denen jemand markiert ist – getrennt von den eigenen Fotos.',
      'Entfernen: Die markierte Person und der Verfasser können die Markierung jederzeit entfernen.',
    ],
  },
  {
    id: '2026-12-31-20',
    title: 'Neuer Beitrag, Fotos bearbeiten',
    items: [
      'Neue Ansicht: Foto und Text stehen nebeneinander, Fang, Fischart & Länge und Sichtbarkeit sind kurze Zeilen.',
      'Foto antippen: Zuschneiden (4:5, 1:1, 16:9, Original), Ausschnitt verschieben, zoomen und zentrieren, Drehen und gerade ausrichten, Helligkeit, Kontrast, Sättigung und Wärme, dazu fünf Filter.',
      'Dein Originalfoto im Fangbuch bleibt unverändert, bearbeitet wird nur die Kopie im Beitrag.',
    ],
  },
  {
    id: '2026-12-31-19',
    title: 'Profil kompakter',
    items: [
      'Erfolge und Fischdex: Im Profil stehen sie jetzt als zwei kleine Kacheln nebeneinander, mit Stand, Balken und den neuesten Abzeichen bzw. Arten.',
      'Antippen: Die Kachel öffnet die ganze Übersicht.',
    ],
  },
  {
    id: '2026-12-31-18',
    title: 'Knoten und Montagen überarbeitet',
    items: [
      'Albright-Knoten: Neu, verbindet eine dünne Hauptschnur mit einem dickeren Vorfach.',
      'FG-Knoten: Die Animation zeigt jetzt jeden Schritt klar, bis zum festgezogenen Knoten.',
      'Endbilder: Perfection Loop, Chirurgenknoten, Clinch und Uni enden jetzt in einem fertigen Knoten.',
      'Spinn-Montage: Neu, Geflochtene mit Fluorocarbon-Vorfach (Albright- oder FG-Knoten) und Snap.',
      'Montagen: Wirbel bei Haar-Montage und Fester Pose, Gummistopper statt Stopperknoten bei Laufpose und Deadbait.',
    ],
  },
  {
    id: '2026-12-31-17',
    title: 'Beitrag mit Kamera',
    items: [
      'Plus-Knopf: Im Profil wählst du jetzt zuerst „Bild hochladen“ oder „Foto aufnehmen“.',
      'Kamera: Eigene Kameraansicht mit Wechsel zwischen Front- und Rückkamera, Vorschau zum Bestätigen und Zugang zur Galerie.',
      'Beitrag erstellen: Die Seite lässt sich beim Wischen nicht mehr seitwärts verschieben.',
    ],
  },
  {
    id: '2026-12-31-15',
    title: 'Fischdex mit Bildern',
    items: [
      'Bilder: Jede Fischart im Fischdex hat jetzt ihre eigene Zeichnung mit typischer Form, Flossen, Farben und Muster. Noch nicht gefangene Arten bleiben als graue Silhouette.',
    ],
  },
  {
    id: '2026-12-31-14',
    title: 'Fischdex',
    items: [
      'Fischdex: Im Fangbuch gibt es den neuen Reiter „Fischdex“, ein Album aller Fischarten. Jede Art füllt sich mit deinem ersten Fang. Dein Profil zeigt die letzten Arten.',
      'Sichtbarkeit: Unter Mehr → Konto → Privatsphäre bestimmst du, wer deinen Fischdex sieht. Andere sehen nur Art und Jahr des ersten Fangs, nie Gewässer, Fotos oder Zahlen.',
    ],
  },
  {
    id: '2026-12-31-13',
    title: 'Feedback geben',
    items: [
      'Feedback: Unter Mehr → Feedback geben kannst du uns Lob, Ideen und Fehler schicken, mit Sternen für Fangpunkt und für einzelne Bereiche.',
      'Konto: Zum Abschicken brauchst du ein Konto. App-Version und Gerät werden mitgeschickt, sonst nichts.',
      'Antwort: Wenn du „Rückmeldung erwünscht“ ankreuzt, kannst du eine Antwort bekommen. Du erfährst es per Mitteilung und liest sie unter Feedback geben → Dein Feedback.',
    ],
  },
  {
    id: '2026-12-31-12',
    title: 'Deadbait-Posenmontage',
    items: ['Montagen: Neu ist die Deadbait-Posenmontage mit totem Köderfisch, Laufpose, Stahlvorfach und zwei Drillingen, Schritt für Schritt animiert.'],
  },
  {
    id: '2026-12-31-11',
    title: 'Gewässer-Marken',
    items: [
      'Fisch-Marken: Seen, Flüsse und Teiche haben auf der Karte ein kleines Fisch-Schild, Farbe nach Gewässerart. Antippen öffnet das Gewässer.',
      'Ausschalten: Unter „Ebenen & Legende“ lässt sich „Gewässer-Marken“ ein- und ausschalten. Startest du eine Session, gehen sie von selbst aus.',
    ],
  },
  {
    id: '2026-12-31-10',
    title: 'Angefragt',
    items: ['Folge-Anfrage: Der Knopf „Angefragt“ ist jetzt kurz. Antippen öffnet ein Blatt, in dem du die Anfrage zurückziehen kannst.'],
  },
  {
    id: '2026-12-31-9',
    title: 'Fotos wischen',
    items: [
      'Flüssiger: Beiträge mit mehreren Fotos lassen sich jetzt ruckelfrei hin- und herwischen.',
      'Punkte: Die Punkte unter den Fotos kannst du gedrückt halten und bewegen, dann springt das Karussell mit dem Finger von Foto zu Foto.',
      'Vibration: Beim Wechsel des Fotos vibriert das iPhone kurz, beim Halten der Punkte einmal etwas stärker.',
    ],
  },
  {
    id: '2026-12-31-8',
    title: 'Angelst du noch?',
    items: [
      'Nachfrage: Läuft eine Session 5 Stunden, fragt die iPhone-App per Mitteilung, ob du noch angelst. Am Sperrbildschirm lange drücken zeigt „Ja“ und „Nein – Session beenden“.',
      'Ja: Die nächste Nachfrage kommt nach weiteren 5 Stunden. Pausierte Sessions werden nicht gefragt. Ausschalten kannst du es in den Einstellungen.',
    ],
  },
  {
    id: '2026-12-31-7',
    title: 'Erinnerung vor Angelterminen',
    items: [
      'Mitteilung: Die iPhone-App erinnert dich vor deinen Terminen. Du wählst in den Einstellungen: 1 Tag, 3 Stunden und/oder 1 Stunde vorher (Standard: 1 Stunde).',
      'Knöpfe: Hältst du eine Erinnerung gedrückt, kannst du „Erneut in 1 Stunde erinnern“ oder „Nicht mehr erinnern“ wählen – ohne die App zu öffnen.',
      'Knöpfe: Hältst du eine Erinnerung gedrückt, kannst du „Erneut in 1 Stunde erinnern“ oder „Nicht mehr erinnern“ wählen – ohne die App zu öffnen.',
      'Ohne Uhrzeit: Bei Terminen ohne Uhrzeit kommt die Erinnerung am Abend davor um 18 Uhr bzw. am Morgen um 7 Uhr.',
      'Erlaubnis: Beim ersten Speichern eines Termins fragt iOS einmal nach der Erlaubnis für Mitteilungen. Nichts verlässt dein Gerät.',
    ],
  },
  {
    id: '2026-12-31-6',
    title: 'Neue Leiste',
    items: ['Navigation: Die untere Leiste zeigt den aktiven Bereich jetzt mit einer leuchtenden Linie, die sich als Hügel über ihn wölbt und beim Wechsel mitgleitet.'],
  },
  {
    id: '2026-12-31-5',
    title: 'Route zum Fangplatz',
    items: ['Anfahrt: Auch bei einem Fang mit Position startet „Route planen“ die Navigation in Apple Karten oder Google Maps.'],
  },
  {
    id: '2026-12-31-4',
    title: 'Route zum Angelspot',
    items: [
      'Anfahrt: Bei jedem Ort und geteilten Spot startet „Route planen“ die Navigation in Apple Karten oder Google Maps.',
      'Datenschutz: Das Ziel geht erst an die Karten-App, wenn du den Link antippst.',
    ],
  },
  {
    id: '2026-12-31-3',
    title: 'Cloud-Sicherung',
    items: [
      'Sicherung: Mit Konto und deiner Zustimmung sichert Fangpunkt dein Fangbuch samt Orten, Routen und Fotos automatisch auf dem Server – nur für dich lesbar.',
      'Wiederherstellen: Unter Mehr → Daten & Sicherung holst du alles aus der Cloud zurück, mit Vorschau wie bei einer Datei.',
      'Kontrolle: Du siehst den Verbrauch (bis 500 MB), schaltest die Sicherung aus und löschst sie jederzeit.',
    ],
  },
  {
    id: '2026-12-31-2',
    title: 'Gemeinsam pausieren und beenden',
    items: [
      'Mitteilung: Macht jemand in einer gemeinsamen Session Pause, setzt sie fort oder beendet sie, bekommst du eine Mitteilung.',
      'Bestätigen: Beim Öffnen fragt die App, ob deine Session auch pausieren oder enden soll – erst nach deiner Zustimmung.',
      'Sperrbildschirm: Halte die Mitteilung gedrückt, um direkt anzunehmen oder abzulehnen – ohne die App zu öffnen.',
    ],
  },
  {
    id: '2026-12-31',
    title: 'Neues Fangbuch',
    items: [
      'Fangbuch: Jeder Eintrag ist jetzt eine Karte mit großem Foto, Fischart und Länge.',
      'Kennzahlen: Über der Liste siehst du deine Fänge, den größten Fisch und die Zahl der Gewässer.',
      'Filter: Die Suche bleibt oben, Gewässer, Ergebnis, Zeitraum und Fischart liegen hinter dem Knopf „Filter“.',
    ],
  },
  {
    id: '2026-12-30',
    title: 'Ortssuche im Wetter',
    items: [
      'Wetter: Suche mit der Lupe einen beliebigen Ort in Deutschland. Vorhersage, Warnungen, Pegel und Beißfenster zeigen dann diesen Ort.',
      'Zuletzt gesucht: Die letzten fünf Orte stehen in der Auswahl.',
    ],
  },
  {
    id: '2026-12-29',
    title: 'Mehr Fischarten',
    items: [
      'Fischarten: Über 40 neue Arten zur Auswahl, darunter Huchen, Elritze, Zwergwels, Dorsch, Scholle, Flunder, Makrele und Wolfsbarsch.',
    ],
  },
  {
    id: '2026-12-28',
    title: 'Angelpapiere',
    items: [
      'Wallet: Lege Fischereischein, Erlaubnisscheine und Ausweise mit Foto und Ablaufdatum unter Mehr → Angelpapiere ab.',
      'Erinnerung: Fangpunkt erinnert dich 30, 14, 7 und 1 Tag vor dem Ablauf und am Tag selbst (Mitteilung in der iPhone-App).',
      'Verlängert: Mit einem Fingertipp trägst du das neue Ablaufdatum ein, die Erinnerungen werden neu geplant.',
    ],
  },
  {
    id: '2026-12-27',
    title: 'Profilbild groß',
    items: ['Profilbild: Halte ein Profilbild gedrückt, dann siehst du es groß. Tippen schließt es wieder.'],
  },
  {
    id: '2026-12-26',
    title: 'Live Activity',
    items: [
      'Sperrbildschirm: Deine Session erscheint mit Angelzeit, Fängen, Bissen und Strecke – auch in der Dynamic Island (iPhone-App, ab iOS 16.2).',
      'Knöpfe: Pause, Weiter angeln und Beenden wirken direkt auf dem Sperrbildschirm (ab iOS 17), „Fang erfassen“ öffnet die App.',
      'Einstellungen: Live Activity und Gewässername lassen sich unter Einstellungen ausschalten.',
    ],
  },
  {
    id: '2026-12-25',
    title: 'Anleitung',
    items: [
      'Anleitung: Mehr → Anleitung erklärt alle Angel-Funktionen Schritt für Schritt, mit „Probier’s aus“ zur jeweiligen Funktion.',
      'Kurztour: sieben kurze Schritte, jederzeit wiederholbar – auch unter Einstellungen → Anleitung & Tour.',
      'Neue Nutzer sehen beim ersten Start ein Willkommensblatt mit der Tour.',
    ],
  },
  {
    id: '2026-12-24',
    title: 'Angler entdecken',
    items: [
      'Feed: zwischen den Beiträgen schlagen wir Angler vor, die zu dir passen – wische seitwärts durch die Profile.',
      'Folgen direkt auf der Karte, X blendet einen Vorschlag aus.',
      'Privatsphäre: unter Mehr → Konto → Privatsphäre stellst du Auffindbarkeit, Gewässer und Region ein (Region nur auf Wunsch).',
    ],
  },
  {
    id: '2026-12-23',
    title: 'Fang erfassen neu gestaltet',
    items: [
      'Auswahl: Fang, Fischkontakt, Fehlbiss und Beobachtung als schmale Reiter.',
      'Abschnitte: Fischart, Datum & Uhrzeit, Fotos, Ort und Gewässer mit Symbolen.',
      'Datum und Uhrzeit stehen in einem Feld, unten Abbrechen und Speichern.',
    ],
  },
  {
    id: '2026-12-22',
    title: 'Fang, Ort und Spot neu gestaltet',
    items: [
      'Fang: Kopfkarte, Kacheln für Gewässer und Position, Landesrecht mit Wappen, Wetter und Pegel als Karten.',
      'Ort und geteilter Spot: gleicher Look, Bearbeiten und Löschen unten in der Leiste.',
      'Teilen: Beitrag direkt aus dem Fang erstellen.',
    ],
  },
  {
    id: '2026-12-21',
    title: 'Wetter neu gestaltet',
    items: [
      'Jetzt: Temperatur, Luftdruck mit Trend, Wind mit Böen und Luftfeuchte auf einen Blick.',
      'Ort und Warnungen: Ortswahl als Zeile, Amtliche Warnungen als auffällige Karte.',
      'Einheitlich: Stündlich, 10-Tage, Luftdruck, Beißfenster und Pegel im gleichen Look.',
    ],
  },
  {
    id: '2026-12-20-2',
    title: 'Feed per Wischen aktualisieren',
    items: ['Feed: Ganz oben nach unten wischen lädt neu, mit kleiner Ladeanimation.'],
  },
  {
    id: '2026-12-20',
    title: 'Roter Punkt bei neuen Mitteilungen',
    items: ['Feed: Ein kleiner roter Punkt in der Leiste zeigt, dass es etwas Neues gibt.'],
  },
  {
    id: '2026-12-19',
    title: 'Spots teilen mit Bestätigung',
    items: [
      'Angebot: Biete einem Freund das Teilen an – er nimmt an oder lehnt ab.',
      'Alle Spots: Nach dem Annehmen teilt ihr alle Orte, auch neue gleich automatisch.',
      'Pro Ort: „Mit Freunden geteilt“ lässt sich je Ort ausschalten.',
      'Beenden: Mit dem X oder Wischen nach links, nach Rückfrage.',
    ],
  },
  {
    id: '2026-12-18',
    title: 'Geteilte Spots neu gestaltet',
    items: [
      'Kopfkarte: Dieselbe Abendstimmung wie bei den Kontodetails.',
      'Reiter: Mit dir geteilt und Von dir geteilt mit der Anzahl.',
      'Spot teilen: Knopf zum Auswählen eines deiner Orte.',
    ],
  },
  {
    id: '2026-12-17-2',
    title: 'Fenster wegwischen',
    items: [
      'Gewässerprofil: Nach unten ziehen schließt das Fenster, auch bei allen anderen Fenstern von unten.',
    ],
  },
  {
    id: '2026-12-17',
    title: 'Neues Gewässerprofil',
    items: [
      'Kopfbild: Name und Lage des Gewässers stehen groß über dem Bild.',
      'Reiter: Übersicht, Karte, Regeln und Verbände statt einer langen Seite.',
      'Gewässerkarte: Kartenauszug mit dem ganzen Gewässer, wie in der normalen Karte.',
      'Angeln hier: Landesrecht mit dem Wappen des Bundeslands.',
    ],
  },
  {
    id: '2026-12-16-2',
    title: 'Detailsuche',
    items: [
      'Filter: In der Suchleiste öffnet das Filter-Symbol die Detailsuche über den ganzen Bildschirm.',
      'Umkreis: Alle Gewässer im gewählten Umkreis um deinen Standort, nach Entfernung sortiert.',
      'Gewässerart: Ohne Auswahl siehst du alle Gewässer, mit Auswahl nur die angehakten Arten (See, Teich, Fluss …).',
    ],
  },
  {
    id: '2026-12-16',
    title: 'Schnellere Suche',
    items: [
      'Suche: Ein Tipp auf die Suchleiste öffnet gleich die Tastatur. Die Treffer erscheinen direkt darunter, ohne Zwischenfenster.',
      'Ruhiger: Die Karte bleibt beim Tippen stehen und wird nicht mehr neu gezeichnet.',
    ],
  },
  {
    id: '2026-12-15',
    title: 'Mitteilungen aufräumen und Einladungen beantworten',
    items: [
      'Alle löschen: Ein Knopf entfernt alle Mitteilungen – offene Einladungen bleiben, bis du geantwortet hast.',
      'Wischen: Von rechts nach links löscht nur die gewählte Mitteilung.',
      'Einladungen: Termin und Session erscheinen als Visitenkarte der Person mit ihren Erfolgen. Dort kannst du gleich annehmen oder ablehnen.',
    ],
  },
  {
    id: '2026-12-14',
    title: 'Mitteilungen im Feed',
    items: [
      'Fisch: Rechts oben im Feed zeigt ein kleiner Fisch, wie viele Mitteilungen neu sind – ab 10 steht dort „9+“.',
      'Liste: Gefällt mir, Kommentare, neue Follower, Einladungen und der Beginn einer Session erscheinen mit Profilbild und Nutzername. Ein Tipp führt zum Bild, zum Termin oder zur Session.',
      'Schließen: Von links nach rechts wischen schließt das Fenster wieder.',
    ],
  },
  {
    id: '2026-12-13',
    title: 'Termin-Einladungen beantworten',
    items: [
      'Einladungen: Wer zu einem Angeltermin eingeladen wird, sieht ihn im Angelkalender und kann zusagen oder ablehnen. Bei „Zusagen“ landet der Termin im eigenen Kalender.',
      'Antworten: Am Termin steht, wer zugesagt oder abgesagt hat.',
    ],
  },
  {
    id: '2026-12-12',
    title: 'Angeltermin mit Einladung',
    items: [
      'Termin: Beim Eintragen eines Angeltermins kannst du Freunde einladen. Sie bekommen eine Mitteilung.',
      'Gemeinsamer Start: Mit „Session starten“ am Termin fragst du die Eingeladenen. Deine Session beginnt, sobald jemand bestätigt – nach 2 Minuten kannst du auch ohne sie starten.',
      'Bestätigen: Wer eingeladen ist, bekommt eine Mitteilung und in der App ein Fenster „Session starten?“ – in jedem Bereich, nur nicht beim Hochladen von Profilbild und Beiträgen.',
    ],
  },
  {
    id: '2026-12-11-2',
    title: 'Privatsphäre unter Konto',
    items: [
      'Privatsphäre: Unter Mehr → Konto → Privatsphäre stellst du an einem Ort ein, wer dir folgen darf (Privates Konto) und wer deine Erfolge sieht.',
    ],
  },
  {
    id: '2026-12-11',
    title: 'Neuer Session-Rückblick',
    items: [
      'Rückblick: Neues Kopfbild, Datum und Uhrzeit als Zeilen, Strecke, Dauer und Angelzeit in einer Reihe, Highlights mit Zählern und eine übersichtliche Chronik. Die Karte zeigt weiter deinen Laufweg mit Wiedergabe und deine Einträge.',
      'Gemeinsame Session: Der Rückblick vergleicht dich mit den anderen – größter Fisch, Fänge, Bisse und Zeit am Wasser, dazu Session gesamt und Session-Highlights. Geteilt werden nur diese Kennzahlen, nie deine Route, Orte oder Fotos.',
    ],
  },
  {
    id: '2026-12-10',
    title: 'Session neu gestaltet',
    items: [
      'Session: Neues Kopfbild mit Titel, übersichtliche Angaben, Pause und Beenden nebeneinander, Route (GPS) mit Schalter, Fänge und Bisse als Kacheln und Pausen als eigene Karte. Titel und Notizen änderst du über den Stift.',
      'Gemeinsam angeln: Tippe in der Session auf „Gemeinsam angeln“, um Freunde hinzuzufügen. Wer dabei ist, steht mit Visitenkarte da – mit Stand (Eingeladen, Dabei …) und, ganz klein, den bereits erreichten Erfolgen.',
    ],
  },
  {
    id: '2026-12-09',
    title: 'Follower übersichtlicher',
    items: [
      'Follower: Oben wechselst du zwischen „Follower“ und „Gefolgt“. Darunter suchst du in deiner Liste und – ab 3 Zeichen – nach weiteren Nutzern.',
      'Zeilen: Name mit Profilbild, rechts „Entfernen“ bzw. „Gefolgt“ und „…“ zum Melden oder Blockieren. Anfragen stehen oben bei „Follower“.',
    ],
  },
  {
    id: '2026-12-08',
    title: 'Kontodetails neu',
    items: [
      'Konto: Die Seite unter Mehr → Konto ist neu aufgebaut – oben dein Profilbild, Name und E-Mail-Adresse, darunter Sicherheit, Follower und „Konto löschen“ als übersichtliche Zeilen.',
      'Profil: Beiträge, Follower und Gefolgt stehen jetzt nebeneinander.',
    ],
  },
  {
    id: '2026-12-07',
    title: 'Folgen statt Freundschaft',
    items: [
      'Folgen: Statt Freundschaftsanfragen folgst du jetzt anderen Anglern. Im Profil siehst du Follower und Gefolgt – auch bei anderen.',
      'Privates Konto: Standardmäßig an – wer dir folgen möchte, braucht deine Bestätigung. Ausschalten unter Profil → Follower.',
      'Beiträge: Die Sichtbarkeit „Freunde“ heißt jetzt „Follower“. Deine bisherigen Freunde folgen dir weiter und du ihnen.',
      'Spots und gemeinsame Sessions teilst du weiter nur mit Freunden – Leuten, denen du folgst und die dir auch folgen.',
    ],
  },
  {
    id: '2026-12-06-2',
    title: 'Erfolge im Profil',
    items: [
      'Erfolge: Deine Freunde sehen jetzt deine Erfolge in deinem Profil – und du ihre.',
      'Sichtbarkeit: Unter Profil → Erfolge → „Wer sieht deine Erfolge?“ wählst du Freunde, alle mit Konto oder niemand. Übertragen werden nur die Stufen mit Datum, keine Fänge.',
    ],
  },
  {
    id: '2026-12-06',
    title: 'Feed und Profile',
    items: [
      'Feed: Alle Beiträge haben jetzt dieselbe Größe (Hochformat). Beim Scrollen verschieben sich die Fotos nicht mehr – zum nächsten Foto wischst du zur Seite.',
      'Profilbild: Das kleine runde Bild ist nicht mehr verzerrt. Ein Tipp darauf öffnet – wie der Name – das Profil.',
      'Profile anderer: Sehen jetzt aus wie dein eigenes, mit Zahlen oben und den Beiträgen als Kacheln. Ein Tipp auf eine Kachel öffnet die Beiträge zum Durchscrollen.',
    ],
  },
  {
    id: '2026-12-05',
    title: 'Anmeldung mit Passwort',
    items: [
      'Konto: Du meldest dich jetzt mit E-Mail-Adresse und Passwort an. Neue Konten bestätigst du per Link oder Code aus der E-Mail.',
      'Bisheriges Konto: Lege unter Mehr → Konto ein Passwort fest – oder nutze „Passwort vergessen?“. Profil, Beiträge und Freunde bleiben.',
      'Sicherheit: Passwort ändern, E-Mail-Adresse ändern und „Auf allen anderen Geräten abmelden“ findest du unter Mehr → Konto.',
      'iPhone: Dein Passwort kann im Schlüsselbund gespeichert und per Face ID ausgefüllt werden.',
    ],
  },
  {
    id: '2026-12-04',
    title: 'Beiträge sicher auf dem Server',
    items: [
      'Beiträge: Mit Konto werden alle deine Beiträge jetzt automatisch auf dem Server gesichert – auch ältere. Freunde sehen sie im Feed, „Alle“ erscheinen unter Entdecken.',
      'Sichtbarkeit: Neu ist „Nur ich“ – der Beitrag ist gesichert, aber nur für dich sichtbar.',
      'Mehrere Geräte: Dein Profil zeigt auf jedem Gerät deine Beiträge.',
      'Stand: Am Beitrag und unter Einstellungen siehst du, ob alles gesichert ist. Klappt es nicht, versucht Fangpunkt es automatisch erneut.',
    ],
  },
  {
    id: '2026-12-03',
    title: 'Mehr Mitteilungen',
    items: [
      'Mitteilungen: Neu auch bei neuen Beiträgen von Freunden, weiteren Kommentaren unter Beiträgen, die du kommentiert hast, sowie Zusagen und Highlights in gemeinsamen Sessions.',
      'Einstellungen: Unter Mitteilungen siehst du, ob dein iPhone angemeldet ist, und kannst eine Test-Mitteilung senden.',
    ],
  },
  {
    id: '2026-12-02-3',
    title: 'Beiträge wie bei Instagram',
    items: [
      'Beiträge: Fischart und Länge stehen jetzt direkt unter deinem Namen – im Profil und im Feed.',
      'Profil: Tippst du auf ein Bild, kannst du nach unten weiterscrollen und siehst deine nächsten Beiträge.',
      'Optionen: Bearbeiten, Anheften, Teilen und Löschen findest du über „⋯“ rechts neben dem Namen. Unter dem Bild bleibt es aufgeräumt.',
    ],
  },
  {
    id: '2026-12-02-2',
    title: 'Beiträge teilen',
    items: [
      'Profil: Liegen Beiträge noch nur auf deinem Gerät (z. B. von vor der Anmeldung), zeigt das Profil einen Hinweis mit „Alle teilen“.',
      'Beitrag: Klappt das Teilen nicht, siehst du das jetzt und kannst es erneut versuchen.',
    ],
  },
  {
    id: '2026-12-02',
    title: 'Profil teilen',
    items: [
      'Profil: „Profil teilen“ schickt einen Link zu deinem Profil, z. B. per WhatsApp. Im Link steht nur dein Nutzername.',
      'iPhone-App: Tippt jemand mit Fangpunkt auf den Link, öffnet sich dein Profil direkt in der App – mit „Freund hinzufügen“.',
    ],
  },
  {
    id: '2026-12-01',
    title: 'Freunde finden und Profile ansehen',
    items: [
      'Suche: Unter Profil → Freunde findest du andere über Nutzername oder Namen (ab 3 Zeichen).',
      'Profile: Tippe auf einen Namen im Feed oder in der Freundesliste. Freunde sehen deinen Profiltext, Lieblingsfische, Methoden, Region und deine angehefteten Beiträge – Fremde nicht.',
      'Sessions: „Zusammenfassung teilen“ macht aus einer beendeten Session einen Beitrag mit Angelzeit, Fängen und Arten – ohne Route, Koordinaten oder Gewässernamen.',
    ],
  },
  {
    id: '2026-11-30',
    title: 'Route im Hintergrund',
    items: [
      'iPhone-App: Während einer laufenden Session wird deine Route jetzt auch bei gesperrtem Bildschirm aufgezeichnet. iOS zeigt das mit der blauen Standort-Anzeige; Pause oder Ende halten die Aufzeichnung an. Die Route bleibt auf deinem Gerät.',
    ],
  },
  {
    id: '2026-11-29',
    title: 'Profil erweitern',
    items: [
      'Profil: Lieblingsfische, bevorzugte Methoden und deine Region (nur das Bundesland) kannst du jetzt freiwillig angeben.',
      'Highlights: Bis zu drei Beiträge lassen sich oben im Profil anheften.',
    ],
  },
  {
    id: '2026-11-28',
    title: 'Teilen',
    items: [
      'Beiträge: Deine eigenen Beiträge kannst du über das Teilen-Symbol weitergeben – mit Fotos und Text, nie mit dem Fangort.',
      'iPhone-App: Sicherung, CSV-Export und Kalenderdatei öffnen das Teilen-Menü, z. B. „In Dateien sichern“.',
    ],
  },
  {
    id: '2026-11-27',
    title: 'Kleine Verbesserungen',
    items: [
      'Session-Rückblick: Der Knopf zum Schließen bleibt beim Scrollen oben rechts sichtbar.',
      'Suche: Ist auf deinem Gerät „Bewegung reduzieren“ eingeschaltet, springt die Karte direkt zum Treffer statt zu fliegen.',
    ],
  },
  {
    id: '2026-11-26',
    title: 'Eigene Gewässerregeln',
    items: [
      'Gewässerprofil: Trag die Regeln von deinem Erlaubnisschein ein, z. B. Mindestmaße oder Nachtangelverbot. Sie bleiben auf deinem Gerät und stehen beim Erfassen eines Fangs an diesem Gewässer neben dem Landesrecht – als deine Notiz, nicht von Fangpunkt geprüft.',
      'Landesrecht beim Fang: Liegt das Gewässer laut Kartendaten in einem anderen Bundesland als der Fangpunkt, fragt Fangpunkt nach, welches Landesrecht gilt.',
    ],
  },
  {
    id: '2026-11-25',
    title: 'Highlights gemeinsamer Sessions',
    items: [
      'Gemeinsam angeln: Teile einen Fang der Session als Highlight – Fang öffnen, „Posten“, Haken bei „Als Highlight teilen“. Sehen können es nur die Teilnehmer, im Feed und in der Session.',
      'In der Session stehen jetzt alle Highlights und wie viele dabei waren.',
    ],
  },
  {
    id: '2026-11-24',
    title: 'Gemeinsam angeln',
    items: [
      'Sessions: Lade während einer Session Freunde ein – höchstens 10 Personen sind gemeinsam dabei. Eingeladene sagen unter Fangbuch → Sessions zu oder ab und bekommen eine eigene Session.',
      'Geteilt wird nur, wer dabei ist (und auf Wunsch der Gewässername). Positionen, Routen und Fänge bleiben auf deinem Gerät.',
    ],
  },
  {
    id: '2026-11-23',
    title: 'Entdecken',
    items: [
      'Feed: Neuer Reiter „Entdecken“ mit Beiträgen, die andere für alle sichtbar teilen – zuletzt geteilt zuerst. Blockierte Personen erscheinen dort nicht.',
      'Beiträge: Wählst du beim Posten „Alle“, kann den Beitrag jeder mit Fangpunkt-Konto sehen. Gegen Spam gehen höchstens 20 neue Beiträge in 24 Stunden.',
    ],
  },
  {
    id: '2026-11-22',
    title: 'Beiträge speichern',
    items: [
      'Feed: Mit dem Lesezeichen rechts unter einem Beitrag speicherst du ihn. Wiederfinden unter Profil → Gespeichert. Nur du siehst, was du gespeichert hast.',
    ],
  },
  {
    id: '2026-11-21',
    title: 'Fischart und Länge am Beitrag',
    items: [
      'Beiträge: Fischart und Länge lassen sich jetzt freiwillig angeben – beim Posten aus einem Fang sind sie schon ausgefüllt. Im Feed steht dann z. B. „Hecht · 87 cm“. Der Fangort wird nie geteilt.',
    ],
  },
  {
    id: '2026-11-20',
    title: 'Erfolge',
    items: [
      'Profil: Neue Erfolge in Bronze, Silber und Gold – für Fänge, Fischarten, Gewässer, Sessions, Hecht, Zander und Großfisch, dazu „Erster Fang“. Unter „Alle ansehen“ siehst du, was zur nächsten Stufe fehlt.',
      'Berechnet aus deinem Fangbuch auf dem Gerät. Eine erreichte Stufe bleibt, auch wenn du später Einträge löschst.',
    ],
  },
  {
    id: '2026-11-19',
    title: 'Beißprognose',
    items: [
      'Wetter: Jeder Tag der Vorhersage zeigt jetzt „günstig“, „mittel“ oder „schwierig“. Im Tagesdetail stehen die Gründe – Luftdruck-Verlauf, Wind, Bewölkung, Regen, Temperatur – und die Dämmerungszeiten.',
      'Das ist eine Faustregel, keine Fanggarantie. Bei Gewitter oder Sturm gibt es zusätzlich einen Sicherheitshinweis.',
    ],
  },
  {
    id: '2026-11-18',
    title: 'Kartenfilter',
    items: [
      'Karte: Unter „Ebenen & Legende“ blendest du Fänge, Fischkontakte, Fehlbisse, Beobachtungen, deine Orte und Spots von Freunden einzeln aus und ein. Die Auswahl merkt sich dein Gerät; ist etwas ausgeblendet, ist der Knopf hervorgehoben.',
    ],
  },
  {
    id: '2026-11-17',
    title: '„Mehr“ übersichtlicher',
    items: [
      'Mehr: Die Bereiche stehen jetzt in Gruppen – Planen & Lernen, Recht & Regeln, Konto & Daten, App. Neu dort: der Angelkalender und die Regeln der Community.',
    ],
  },
  {
    id: '2026-11-16',
    title: 'Hecht beim Doppeltipp',
    items: [
      'Gefällt mir: Tippst du zweimal auf ein Foto im Feed oder in deinem Beitrag, schwimmt ein kleiner Hecht durchs Bild zum Daumen – und der Beitrag gefällt dir.',
      'Ein Doppeltipp nimmt „Gefällt mir“ nie zurück. Bei reduzierter Bewegung wechselt nur der Daumen.',
    ],
  },
  {
    id: '2026-11-15',
    title: 'Profilbilder für Freunde',
    items: [
      'Profilbild: Bist du angemeldet, sehen deine Freunde dein Bild jetzt im Feed, bei Kommentaren und in der Freundesliste – und du ihres.',
      'Ändern oder Entfernen wirkt auch dort; das alte Bild wird ersetzt bzw. gelöscht.',
    ],
  },
  {
    id: '2026-11-14',
    title: 'Profilbild zuschneiden',
    items: [
      'Profilbild: Nach der Auswahl schiebst und zoomst du dein Bild im Kreis zurecht – mit dem Finger, zwei Fingern oder dem Regler. Gespeichert wird genau dieser Ausschnitt, ohne Standortdaten.',
    ],
  },
  {
    id: '2026-11-13',
    title: 'iPhone-App fühlt sich nativer an',
    items: [
      'iPhone-App: Die Oberfläche federt nicht mehr nach, zoomt nicht ungewollt und markiert keinen Text mehr – die Karte lässt sich wie gewohnt verschieben und zoomen.',
      'Tastatur: Die Ansicht schiebt sich nicht mehr nach oben, die untere Leiste macht beim Tippen Platz.',
      'Vibration: Kurzes Feedback beim Speichern eines Fangs, bei „Gefällt mir“ und beim Wischen über die Leiste – abschaltbar unter Einstellungen.',
    ],
  },
  {
    id: '2026-11-12',
    title: 'Gewässer übersichtlicher',
    items: [
      'Gewässer: Antippen zeigt oben das Wichtigste – Art, Lage, Fläche, deine Orte und Fänge und „Hier markieren“. Darunter „Angeln hier“ mit Landesrecht und Gewässerkarte; weitere Angaben zum Aufklappen.',
    ],
  },
  {
    id: '2026-11-11',
    title: 'Wetter im Fangpunkt-Look',
    items: [
      'Wetter: Die Vorhersage hat jetzt die Farben von Fangpunkt – hell wie dunkel passend zum Rest der App.',
    ],
  },
  {
    id: '2026-11-10',
    title: 'Mitteilungen in der iPhone-App',
    items: [
      'Mitteilungen: In der iPhone-App bekommst du eine Mitteilung bei Freundschaftsanfragen, „Gefällt mir“, Kommentaren und geteilten Spots. Antippen öffnet die passende Stelle.',
      'Einstellungen: Unter Mehr → Einstellungen → Mitteilungen schaltest du jede Art einzeln ab.',
    ],
  },
  {
    id: '2026-11-09',
    title: 'Gefällt mir und Kommentare mit Freunden',
    items: [
      'Feed: Unter jedem Beitrag kannst du jetzt „Gefällt mir“ geben und kommentieren – deine Freunde sehen es.',
      'Eigene Beiträge: Ist ein Beitrag geteilt, siehst du, wem er gefällt und was deine Freunde schreiben. Unpassende Kommentare kannst du unter deinem Beitrag löschen oder melden.',
    ],
  },
  {
    id: '2026-11-08',
    title: 'Melden und Blockieren',
    items: [
      'Melden: Über „…“ an Beiträgen im Feed, geteilten Spots und Freunden meldest du Inhalte, die gegen die Regeln verstoßen. Wir prüfen jede Meldung innerhalb von 24 Stunden.',
      'Blockieren: Blockierte Personen sehen deine Beiträge und Spots nicht mehr und können dir keine Anfragen schicken. Aufheben unter Profil → Freunde → Blockiert.',
      'Regeln der Community: Vor dem ersten Anmeldecode bestätigst du die Regeln. Nachlesen über den Link unter Mehr → Konto.',
    ],
  },
  {
    id: '2026-11-07',
    title: 'Spots teilen',
    items: [
      'Spots teilen: Tippe auf der Karte auf einen deiner Orte und dann auf „Teilen“ – mit allen Freunden oder einem ausgewählten Freund, mit genauer Position.',
      'Geteilte Spots: Spots deiner Freunde erscheinen als violette Pins auf der Karte und unter Profil → Geteilte Spots. Mit „In meine Orte übernehmen“ landen sie bei deinen eigenen Orten.',
    ],
  },
  {
    id: '2026-11-06',
    title: 'Feed',
    items: [
      'Feed: Neuer Punkt in der unteren Leiste – hier siehst du die geteilten Beiträge deiner Freunde und deine eigenen, neueste zuerst.',
    ],
  },
  {
    id: '2026-11-05',
    title: 'Beiträge teilen',
    items: [
      'Beiträge teilen: Bist du angemeldet, wird ein neuer Beitrag mit Fotos und Text geteilt – sichtbar für deine Freunde oder für alle. Ältere Beiträge teilst du über „Teilen“, zurücknehmen geht mit „Nicht mehr teilen“.',
    ],
  },
  {
    id: '2026-11-04',
    title: 'Freunde',
    items: [
      'Freunde: Im Profil unter „Freunde hinzufügen“ schickst du Anfragen über den Nutzernamen, nimmst Anfragen an oder lehnst sie ab. Dafür brauchst du ein Konto (Mehr → Konto).',
    ],
  },
  {
    id: '2026-11-03',
    title: 'Konto',
    items: [
      'Konto: Unter Mehr → Konto kannst du jetzt freiwillig ein Konto mit Nutzernamen anlegen – angemeldet wird mit einem Code per E-Mail, ohne Passwort. Fangbuch, Fotos und Angelstellen bleiben weiter nur auf deinem Gerät.',
    ],
  },
  {
    id: '2026-10-30',
    title: 'Solunar im Tagesdetail',
    items: [
      'Wetter: Im Tagesdetail stehen jetzt auch die Solunar-Zeiten des Tages – als Leiste über den Tag, mit Haupt- und Nebenzeiten und der Mondphase (Theorie, wissenschaftlich nicht belegt).',
      'Beißfenster: Die lange Solunar-Liste unten auf der Wetter-Seite ist weg – die Zeiten findest du jetzt beim jeweiligen Tag.',
    ],
  },
  {
    id: '2026-10-28',
    title: 'Neues Wetter',
    items: [
      'Wetter: Neu gestaltet – mit großer Temperatur, Stundenleiste samt Sonnenauf- und -untergang und einer 10-Tage-Vorhersage mit Temperaturbalken.',
      'Tagesdetail: Tippe auf einen Tag – dann siehst du Temperatur (tatsächlich und gefühlt), Regenwahrscheinlichkeit, Wind und Luftdruck über den Tag.',
    ],
  },
  {
    id: '2026-10-27-4',
    title: 'Köderführung',
    items: [
      'Köderführung: Unter Mehr → Knoten, Montagen & Köderführung zeigen acht Techniken wie Jiggen, Faulenzen, Twitchen und Jerken, wie du deinen Köder führst – mit Animation, in der du siehst, wie die Rute geführt wird und wie der Köder dabei unter Wasser schwimmt, und mit Erklärung, wofür sie gut sind.',
    ],
  },
  {
    id: '2026-10-27-3',
    title: 'Gefällt mir und Kommentare',
    items: [
      'Gefällt mir: Tippe unter einem Beitrag auf den Daumen – oder tippe zweimal schnell aufs Foto.',
      'Kommentare: „Kommentieren“ öffnet ein Fenster von unten – zum Schließen einfach herunterziehen. Vorerst sind „Gefällt mir“ und Kommentare nur deine eigenen; mit dem Konto können Freunde mitmachen.',
      'Sichtbarkeit: Beim Posten wählst du „Freunde“ oder „Alle“ – das gilt, sobald es Konten gibt.',
    ],
  },
  {
    id: '2026-10-27-2',
    title: 'Profil',
    items: [
      'Profil: In der Mitte der unteren Leiste wartet jetzt dein Profil – mit Profilbild, Name, ein paar Worten über dich und deinen Beiträgen als Fotoraster.',
      'Beiträge: Poste Fotos mit Text, auf Wunsch verknüpft mit einem Fang – auch direkt aus dem Fangbuch über „Im Profil posten“. Alles bleibt vorerst auf deinem Gerät.',
      'Statistik: Sie ist jetzt ein Reiter im Fangbuch (Einträge | Statistik).',
    ],
  },
  {
    id: '2026-10-27',
    title: 'Montagen',
    items: [
      'Montagen: Unter Mehr → Knoten & Montagen findest du jetzt acht bewährte Montagen – vom Carolina-Rig bis zur Laufpose. Jede zeigt Schritt für Schritt, wie sie aufgebaut wird, und erklärt, wofür sie gut ist.',
    ],
  },
  {
    id: '2026-10-25-8',
    title: 'Konto',
    items: [
      'Konto (demnächst): Unter Mehr → Konto entsteht ein freiwilliges Konto, mit dem du bald Freunde hinzufügen kannst. Fangbuch, Fotos und Angelstellen bleiben weiter nur auf deinem Gerät.',
    ],
  },
  {
    id: '2026-10-25-7',
    title: 'Alle Knoten animiert',
    items: [
      'Knoten: Jetzt zeigen alle neun Knoten Schritt für Schritt, wie die Schnur läuft – neu sind Doppelter Uni-Knoten, FG-Knoten, Chirurgenknoten, Perfection Loop, Spulenknoten und Snell-Knoten. Bei Verbindungsknoten ist das Vorfach orange.',
    ],
  },
  {
    id: '2026-10-25-6',
    title: 'Knoten',
    items: [
      'Knoten: Unter Mehr → Knoten findest du die wichtigsten Angelknoten mit Einsatzzweck. Clinch-, Palomar- und Uni-Knoten zeigen Schritt für Schritt als Animation, wie die Schnur läuft – weitere folgen.',
    ],
  },
  {
    id: '2026-10-25-5',
    title: 'Gewässerkarten in NRW',
    items: [
      'Gewässerkarten in NRW: Für 20 Seen und Talsperren – z. B. Möhne-, Bigge-, Sorpe- und Rurtalsperre, Baldeneysee, Bever- und Wuppertalsperre – führt die Gewässerkarte direkt zur Seite des Verbands oder Betreibers.',
    ],
  },
  {
    id: '2026-10-25-4',
    title: 'Gewässerkarte',
    items: [
      'Gewässerkarte: Tippe auf ein Gewässer – unter „Gewässerkarte“ siehst du, wo es die Angelkarte gibt. Bei geprüften Gewässern führt „Zur Angelkarten-Seite“ direkt zum Verein, Verband oder Betreiber, sonst zur Angelkarten-Seite des Landesverbands.',
      'Eigener Link: Kennst du die Seite deines Vereins, speichere sie am Gewässer. Der Link bleibt auf deinem Gerät und ist Teil deiner Sicherung.',
    ],
  },
  {
    id: '2026-10-25-3',
    title: 'Suche im Angelrecht',
    items: [
      'Fischart suchen: In jedem Bundesland unter Mehr → Angelrecht findest du eine Art schnell über das Suchfeld (auch mit wissenschaftlichem Namen oder z. B. „Waller“).',
      'Nur Fische in der Schonzeit: Ein Knopf zeigt nur die Arten, die heute Schonzeit haben – mit ihren Maßen und den ganzjährig geschonten Arten.',
    ],
  },
  {
    id: '2026-10-25-2',
    title: 'Angelrecht NRW',
    items: [
      'Angelrecht NRW: Schonzeiten, Mindestmaße, ganzjährig geschützte Arten und die Regeln zu Fischereischein, Fischereiabgabe und Erlaubnisschein – aus dem amtlichen Text (Landesfischereigesetz und -verordnung, Stand Juli 2026).',
      'Warnung beim Erfassen jetzt auch in NRW: Liegt ein Fang in der Schonzeit oder unter dem Mindestmaß, weist Fangpunkt darauf hin. Keine Rechtsauskunft.',
    ],
  },
  {
    id: '2026-10-25',
    title: 'Oktober 2026',
    items: [
      'Session-Rückblick: Während einer Session zeichnet Fangpunkt deinen Weg auf (solange die App offen ist). Nach dem Beenden siehst du die Route als Animation auf der Karte, mit deinen Fängen, Highlights und einer Chronik.',
      'Wetter schon beim Erfassen: Unter „Mehr Details“ siehst du das Wetter am Fangort und kannst es in die Felder übernehmen.',
      'Pegel am Fang: Der Wasserstand am nächsten Pegel wird zum Fang gespeichert; in den Beißfenstern gibt es „Bisse nach Pegellage“.',
      'Karte: Sie bleibt nach einem Seitenwechsel, wo du sie verlassen hast. Neuer Knopf „Zu meinem Standort“.',
      'Neue Fischarten: Lachs, Meerforelle und Stör.',
      'Anonyme Nutzungszählung: Gezählt wird nur, welche Bereiche geöffnet werden – abschaltbar in den Einstellungen.',
    ],
  },
];
