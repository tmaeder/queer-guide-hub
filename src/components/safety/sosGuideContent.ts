/**
 * "How SOS works", in the languages it has been written in. Everything here is
 * a promise to someone who may be in danger: change it together with send_sos,
 * push-dispatcher (kind "sos"), the sos_alerts read policy, the all clear
 * (sos_report_ok, sos_confirm_talk) and the jobs sos_location_purge and
 * sos_reminders.
 *
 * Other interface languages show English and say so with the language switch.
 */
interface GuideSection {
  id: 'sender' | 'end' | 'contact' | 'privacy' | 'limits';
  title: string;
  items: string[];
}

export interface SosGuide {
  title: string;
  intro: string;
  notEmergency: string;
  chooseContacts: string;
  sections: GuideSection[];
}

export const SOS_GUIDE: Record<'en' | 'de', SosGuide> = {
  en: {
    title: 'How SOS works',
    intro: 'An SOS tells your friends on Queer Guide that you need help, and where you are.',
    notEmergency:
      'SOS does not call the police, an ambulance or a hotline, and nobody at Queer Guide watches it. In immediate danger, call the emergency number first.',
    chooseContacts: 'Choose SOS contacts',
    sections: [
      {
        id: 'sender',
        title: 'Sending an SOS',
        items: [
          'At first, all your friends on Queer Guide get your SOS. Under Profile → SOS contacts you can switch each person off or on. When you add or accept a friend, we ask you.',
          'Open the Hub menu, tap “SOS” at the top and confirm.',
          'You can try it first: “Practice SOS” above your SOS contacts shows every step and sends nothing.',
          'Your device may ask to share your location. If you decline, or it takes longer than 5 seconds, the SOS is sent without it. You see which one happened.',
          'You can send the next SOS after 5 minutes.',
        ],
      },
      {
        id: 'end',
        title: 'Ending an SOS',
        items: [
          'Once you are safe, open your SOS and tap “I am okay”. Everyone you alerted is told and asked to speak with you. You find it in your inbox, and for 24 hours under “View your open SOS” above your SOS contacts.',
          'The SOS ends when one of them has spoken with you and confirms that all is well. Then everyone gets the all clear and the location is deleted.',
          'You cannot end it alone. That protects you if someone else has your phone or puts pressure on you.',
          'If nobody confirms a conversation within about 15 minutes, everyone is reminded once.',
        ],
      },
      {
        id: 'contact',
        title: 'If someone chose you',
        items: [
          'They trust you to react if they need help. You do not have to do anything right now.',
          'Turn on notifications on every device you use. Without them you see an SOS only when you open Queer Guide. On an iPhone, add Queer Guide to the home screen first.',
          'When an SOS arrives, open it. You see who sent it, when, and the location if it was shared. Call or message them straight away.',
          'Tap “I will get in touch”, so the others know. After the call, tap “I have spoken” and say whether all is well or help is still needed. We cannot check that you really spoke, so only confirm it if you did.',
          'If you cannot reach them and think they are in danger, call the emergency number for the place where they are and give the location. Where the police can be a risk for queer people, ask them first if you can.',
          'If you do not want to be an SOS contact, ask them to remove you.',
        ],
      },
      {
        id: 'privacy',
        title: 'Who sees what',
        items: [
          'Only the people an SOS was sent to can see its location, and only while you are friends on Queer Guide.',
          'The location is where you were when you sent it. It does not follow you.',
          'The location is deleted with the all clear, and otherwise automatically after 7 days. That an SOS was sent, by whom and when, stays visible to the people who received it.',
          'The person who sent the SOS sees who was alerted. The others only see who is getting in touch and who confirmed the conversation.',
          'The notification on the phone says “Urgent message”, without your name or location. With discreet notifications on, it says only “New notification”.',
          'People you switch on are told. People you switch off are not.',
        ],
      },
      {
        id: 'limits',
        title: 'What SOS cannot do',
        items: [
          'It needs an internet connection, and a phone that is off or silent can miss it. We cannot guarantee that anyone sees it in time.',
          'Agree on a second way to reach each other, such as a phone number.',
        ],
      },
    ],
  },
  de: {
    title: 'So funktioniert SOS',
    intro:
      'Ein SOS sagt deinen Freund*innen auf Queer Guide, dass du Hilfe brauchst und wo du bist.',
    notEmergency:
      'SOS ruft weder Polizei noch Rettungsdienst oder ein Hilfetelefon, und niemand bei Queer Guide schaut mit. Bei akuter Gefahr ruf zuerst den Notruf an.',
    chooseContacts: 'SOS-Kontakte auswählen',
    sections: [
      {
        id: 'sender',
        title: 'Ein SOS senden',
        items: [
          'Am Anfang bekommen alle deine Freund*innen auf Queer Guide dein SOS. Unter Profil → SOS-Kontakte kannst du jede Person aus- oder einschalten. Bei jeder neuen Freundschaft fragen wir dich.',
          'Öffne das Hub-Menü, tippe oben auf „SOS“ und bestätige.',
          'Du kannst es vorher ausprobieren: „SOS üben“ über deinen SOS-Kontakten zeigt jeden Schritt und verschickt nichts.',
          'Dein Gerät fragt eventuell, ob es deinen Standort teilen darf. Lehnst du ab oder dauert es länger als 5 Sekunden, geht das SOS ohne Standort raus. Du siehst danach, ob er dabei war.',
          'Das nächste SOS kannst du nach 5 Minuten senden.',
        ],
      },
      {
        id: 'end',
        title: 'Ein SOS beenden',
        items: [
          'Bist du in Sicherheit, öffne dein SOS und tippe auf „Mir geht es gut“. Alle Alarmierten erfahren davon und werden gebeten, mit dir zu sprechen. Du findest dein SOS im Postfach und 24 Stunden lang unter „Dein offenes SOS ansehen“ über deinen SOS-Kontakten.',
          'Das SOS endet, wenn jemand von ihnen mit dir gesprochen hat und bestätigt, dass alles gut ist. Dann bekommen alle Entwarnung, und der Standort wird gelöscht.',
          'Allein kannst du es nicht beenden. Das schützt dich, falls jemand anderes dein Handy hat oder dich unter Druck setzt.',
          'Bestätigt etwa 15 Minuten lang niemand ein Gespräch, werden alle einmal erinnert.',
        ],
      },
      {
        id: 'contact',
        title: 'Wenn dich jemand ausgewählt hat',
        items: [
          'Die Person vertraut darauf, dass du reagierst, wenn sie Hilfe braucht. Im Moment musst du nichts tun.',
          'Schalte Benachrichtigungen auf jedem Gerät ein, das du nutzt. Ohne sie siehst du ein SOS erst, wenn du Queer Guide öffnest. Auf dem iPhone musst du Queer Guide vorher zum Home-Bildschirm hinzufügen.',
          'Kommt ein SOS an, öffne es. Du siehst, von wem es ist, wann es gesendet wurde und den Standort, falls er geteilt wurde. Ruf die Person sofort an oder schreib ihr.',
          'Tippe auf „Ich melde mich“, damit die anderen Bescheid wissen. Nach dem Anruf tippst du auf „Ich habe gesprochen“ und gibst an, ob alles gut ist oder noch Hilfe gebraucht wird. Wir können nicht prüfen, ob ihr wirklich gesprochen habt. Bestätige es deshalb nur, wenn es stimmt.',
          'Erreichst du sie nicht und glaubst, dass sie in Gefahr ist, ruf den Notruf für den Ort an, an dem sie ist, und nenne den Standort. Wo die Polizei für queere Menschen ein Risiko sein kann, frag die Person vorher, wenn das möglich ist.',
          'Möchtest du kein SOS-Kontakt sein, bitte die Person, dich zu entfernen.',
        ],
      },
      {
        id: 'privacy',
        title: 'Wer was sieht',
        items: [
          'Den Standort sehen nur die Personen, an die das SOS ging, und nur solange ihr auf Queer Guide befreundet seid.',
          'Der Standort zeigt, wo du beim Senden warst. Er wandert nicht mit.',
          'Mit der Entwarnung wird der Standort gelöscht, sonst automatisch nach 7 Tagen. Dass und wann du ein SOS gesendet hast, bleibt für die Empfänger*innen sichtbar.',
          'Wer das SOS gesendet hat, sieht, wer alarmiert wurde. Die anderen sehen nur, wer sich meldet und wer das Gespräch bestätigt hat.',
          'Auf dem Handy steht nur „Dringende Nachricht“, ohne deinen Namen oder Standort. Mit diskreten Benachrichtigungen steht dort nur, dass es eine neue Benachrichtigung gibt.',
          'Wen du einschaltest, der erfährt davon. Vom Ausschalten erfährt niemand.',
        ],
      },
      {
        id: 'limits',
        title: 'Was SOS nicht kann',
        items: [
          'SOS braucht Internet, und auf einem ausgeschalteten oder stummen Handy kann es untergehen. Wir können nicht garantieren, dass es jemand rechtzeitig sieht.',
          'Vereinbart einen zweiten Weg, euch zu erreichen, zum Beispiel per Telefonnummer.',
        ],
      },
    ],
  },
};
