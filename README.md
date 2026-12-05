# מחברת המתכונים

אתר סטטי, בלי שלב build: HTML, CSS ו־JS רגילים. הוא רץ ב־GitHub Pages, ואפשר להתקין אותו כאפליקציה באייפון ובטאבלט.

## מבנה
```
index.html  app.js  app.css  manifest.webmanifest  icon.png
recipes/index.json        ← רשימת מזהי המתכונים, לפי סדר התצוגה
recipes/<id>.json         ← קובץ לכל מתכון
images/<id>.jpg           ← תמונות (לא חובה)
```

## פורמט מתכון
```jsonc
{
  "id": "chocolate-cake",                 // זהה לשם הקובץ
  "title": "…", "subtitle": "…", "tags": ["עוגה", "מתוק"],
  "yield": { "amount": 12, "label": "פרוסות" },   // מאפשר שינוי כמויות לפי מנות
  "pan":   { "shape": "round", "d": 24 },        // או rect עם w ו-h, או square עם w. מאפשר שינוי כמויות לפי תבנית
  "temp": 175, "image": "images/chocolate-cake.jpg",
  "oven": { "mode": "topbottom", "rapid": true, "shelf": 2 },   // תוכנית בתנור הבית; preheat (בדקות) אופציונלי
  "ingredients": [
    { "id": "flour", "name": "קמח לבן", "qty": 115, "unit": "g", "group": "לעוגה" }
    // unit: g | ml | tsp | tbsp | cup | pcs | pinch
    // qty: null מציג "לפי הטעם", אפשר להחליף בטקסט אחר עם unitText
    // fixed: true – הכמות לא משתנה בשינוי כמויות
    // shopName – שם אחיד לרשימת הקניות, כדי ש"ביצה להברשה" תתאחד עם "ביצים"
    // noShop: true – לא נכנס לרשימת הקניות (מים, למשל)
  ],
  "steps": [
    { "short": "מערבבים יבשים",               // התווית בתצוגת הטבלה
      "text": "מערבבים קמח {flour} ו…",      // {id} מוחלף בכמות בסוגריים, לפי הכמויות הנוכחיות
      "uses": ["flour"], "timer": 2, "temp": 175,
      "new": true,          // שלב שמתחיל הכנה נפרדת, למשל ציפוי (בטבלה לא מצטרף לשלב הקודם)
      "with": [5] }         // שלב שמחבר הכנות קודמות (מספרי השלבים)
  ],
  "notes": ["…"], "source": { "name": "…", "url": "…" }
}
```
**חימום התנור:** בשלב האפייה לא כותבים "שחומם מראש", וגם לא כותבים בשלב 1 "מחממים תנור". האתר מוצא את השלב הראשון שיש בו `temp`, ומשם סופר אחורה את משכי השלבים: `timer`, או `dur` כהערכה לשלב עבודה, או 3 דקות כשאין אף אחד מהם. בשלב שבו מצטברות דקות החימום מופיעה הקריאה "מדליקים תנור", וגם בפס העליון ובמצב בישול.

**התנור בבית (Bosch HBG634BS1):** הפרופיל מוגדר ב־`CONFIG.oven` שבתחילת `app.js`. מפתחות התוכניות: `4d` (4D hot air), `topbottom` (Top/bottom heating), `eco` (Hot air eco, בלי חימום מראש), `topbottom-eco`, `hotair-grill`, `grill-large` / `grill-small` (בגריל, `temp` הוא דרגה 1–3), `pizza`, `bottom`, `slow`. חימום מהיר (`rapid`) עובד רק ב־4D ובעליון־תחתון, מ־100° ומעלה. זמני החימום (20 דק׳ רגיל, 10 דק׳ מהיר) הם הערכה, וכדאי לכייל אותם לפי התנור.

**כללים:** מצרכים מסודרים לפי השימוש הראשון שלהם, כדי שהטבלה תצא מדורגת. משקל בגרמים לכל מה שנשקל. כמויות קטנות (פחות מכ-10 גרם, כמו תבלינים, שמרים, אבקת אפייה או וניל) נכתבות בכפיות ובכפות. פריטים שלמים, כמו ביצים ושיני שום, נספרים ביחידות.

## הרצה מקומית
`python3 -m http.server` ואז http://localhost:8000

## העלאה
1. יוצרים ריפו ב-GitHub, למשל `recipe-notebook`, ומעלים את הקבצים.
2. Settings → Pages → Deploy from branch → `main` / root.
3. הכתובת תהיה `https://<user>.github.io/recipe-notebook/`. באייפון: Safari → שיתוף → הוסף למסך הבית.

## בטאבלט במטבח (Home Assistant)
מוסיפים לדשבורד `lovelace-tablet` תצוגה חדשה מסוג panel:
```yaml
title: מתכונים
path: recipes
icon: mdi:chef-hat
type: panel
cards:
  - type: vertical-stack
    cards:
      - type: button
        name: חזרה לבית
        icon: mdi:home
        show_state: false
        tap_action: { action: navigate, navigation_path: /lovelace-tablet/0 }
      - type: iframe
        url: https://<user>.github.io/recipe-notebook/
        aspect_ratio: 150%
```
ובתצוגה הראשית מוסיפים כפתור עם `tap_action: navigate` אל `/lovelace-tablet/recipes`. מצב הקיוסק נשאר כמו שהוא. ברוחב של טאבלט האתר עובר אוטומטית לתצוגה רחבה: המצרכים בצד וההוראות לידם, וגם מצב בישול מוגדל.
