# Dukan: stock aur bill

Readymade kapde ki dukan ke liye app. Kai phone aur computer ek saath, kharid ka daam aur munafa sirf malik ko.

## Pehle dekhna hai (koi account nahi chahiye)
Node.js 22 ya naya chahiye. Folder mein PowerShell kholkar:
```
npm install
npm run demo
```
`malik@demo.in` se login kijiye, password kuch bhi 6 akshar. Phir `staff@demo.in` se dekhiye ki kya chhupa hai. Refresh par demo ka data mit jata hai.

## Asli dukan ke liye setup

### 1. Supabase (data)
1. supabase.com par free account aur naya project banaiye. Region: Mumbai. Database password sambhal kar rakhiye.
2. **SQL Editor** mein `supabase/schema.sql` ka poora text paste karke ek baar **Run** kijiye. Phir usi tarah `supabase/002_din_band.sql`, phir `supabase/003_maal_scan.sql`, aur uske baad `supabase/004_staff_rok.sql` ko bhi ek-ek baar **Run** kijiye.
   - Dukan pehle se chal rahi hai? Tab jo file ab tak nahi chali (`002_din_band.sql`, phir `003_maal_scan.sql`, phir `004_staff_rok.sql`) sirf wahi chalaiye, naya app daalne se pehle. Purana data waisa hi rehta hai.
3. **Authentication > Sign In / Providers > Email** mein **Confirm email** band kijiye. Isse staff ko email link ka intezaar nahi karna padega.
4. Project ki settings se **Project URL** aur **Publishable key** copy kijiye. **Secret** ya **service_role** key kabhi app mein mat daaliye.
5. `.env.example` ko copy karke `.env` naam dijiye aur dono cheezein bhariye.
6. `npm run dev` chalakar **turant malik ka account** banaiye. Jo account sabse pehle banta hai wahi malik hota hai.

### Password bhool gaye: ek baar ka setup
Iske bina login par "Password bhool gaye?" ka link email mein nahi pahunchega.
1. **Authentication > URL Configuration** kholiye.
   - **Site URL:** app ka asli link, jaise `https://meri-dukan.pages.dev`.
   - **Redirect URLs:** wahi link aakhir mein `/` ke saath (`https://meri-dukan.pages.dev/`), aur computer par jaanchne ke liye `http://localhost:5173/`. Apna domain ho to wo bhi. Ye na ho to link galat jagah khulega.
2. **Custom SMTP lagaiye, ye zaroori hai.** Supabase ka apna email sirf project ki team ke email par jata hai, wo bhi ghante mein 2. Staff ko nahi pahunchega.
   - Kisi email service (jaise Brevo, Resend ya apna email) se SMTP ka host, port, username aur password lijiye.
   - **Authentication > Emails > SMTP Settings** mein **Enable custom SMTP** chalu karke wahi bhariye. Ye password sirf Supabase dashboard mein daaliye, app ya `.env` mein kabhi nahi.
   - Email service mein **link tracking** band rakhiye, warna reset link kharab ho jata hai.
   - Iske baad had 30 email ghanta hoti hai. **Authentication > Rate Limits** se badal sakte hain.
3. **Authentication > Emails > Templates > Reset password** mein `{{ .ConfirmationURL }}` wala link waisa hi rehne dein. Baaki likhawat Hinglish mein badal sakte hain.
4. Apne email se ek baar poora chala kar dekhiye.

### 2. Cloudflare Pages (app ka link)
```
npm run build
npx wrangler login
npx wrangler pages deploy dist --project-name meri-dukan
```
Aakhir mein `https://....pages.dev` link milega. Phone par use Chrome mein kholkar menu se **Add to Home screen** kijiye. Camera sirf `https` link par chalta hai.

Code badalne par `npm run build` aur aakhri command dobara chalaiye.

### 3. Roz ka ping (zaroori nahi, par achha hai)
Free project hafte bhar bahut kam use ho to ruk sakta hai. Code ko private GitHub repo mein rakhiye aur **Settings > Secrets and variables > Actions** mein `SUPABASE_URL` aur `SUPABASE_KEY` daaliye. Project phir bhi ruk jaye to Supabase dashboard se chalu ho jata hai, data bacha rehta hai.

## Printer
- **Computer:** thermal printer ka driver daaliye, print window mein wahi printer chuniye, Margins **None** aur Headers and footers band.
- **Android phone:** Bluetooth printer ke liye aksar RawBT jaisa print service app chahiye. Printer kharidne se pehle pooch lijiye ki phone se print hota hai.
- **Sticker:** 50 x 25 mm, 38 x 25 mm ya 50 x 38 mm. Sticker ke liye label printer lagta hai, bill wala roll nahi.
- Settings mein bill ka kagaz 58 ya 80 mm chuniye.

## Roz ka istemaal
- **Maal aaya:** "Maal aaya" tab kholiye aur har piece ka barcode scan kijiye (scanner machine, camera, ya number likhkar). Har scan par stock mein 1 piece judta hai. Galat scan ho to "-1" dabaiye.
  - **Ek jaise bahut piece:** ek piece scan kijiye, phir "Piece likhein" mein **kul** ginti likhiye. 1 scan ke baad 20 likha to 19 aur judenge. List mein jo ginti dikh rahi hai, wahi pichhli kul ginti hai: usi kapde ka maal din mein dobara aaye to purane aur naye jodkar likhiye.
  - **Naya barcode:** saare piece scan kijiye, phir "Naam aur daam bharein". Ye ek hi baar bharna hai, agli baar wahi barcode seedha judega.
  - **Net chala jaye:** scan karte rahiye. Scan phone mein safe rehte hain aur net aate hi khud jud jate hain. Tab tak us phone ke browser ka data mat mitaiye.
  - **Camera se:** ek jaise do kapdon ke beech 2 second ka gap rakhiye.
- **Discount:** bill banate waqt Discount ke dabbe mein number likhiye, ₹ ya % chuniye. Naya daam turant dikhta hai. % wala discount kapda jodne ya hatane par khud naya nikalta hai.
- **Bina barcode wala maal:** Stock > "Bina barcode wala item". App barcode bana dega, sticker print kar lijiye.
- **Galat bill:** Purane bill > bill kholiye > Wapsi. Bill delete nahi hota, taaki hisaab na bigde.
- **Staff:** staff khud account banaye, malik Settings mein "Chalu karein" dabaye. Kaam chhode to "Band karein".
  - Staff sirf bill bana sakta hai, maal jod sakta hai aur stock dekh sakta hai. Naya item (Bina barcode wala item) aur sticker bhi. Baaki sab sirf malik: purane bill, wapsi, daam badalna, stock kam karna, kharcha, din band, hisaab. Ye rok database mein bhi hai.
  - Staff apna galat scan "-1" se hata sakta hai: ek kapde mein aaj jitne piece khud jode, utne hi.
  - Staff bill ka print aur WhatsApp bill bante hi kare. Baad mein chahiye to malik Purane bill se nikale.
- **Kharcha:** Din band > rakam, kis cheez ka, Cash ya UPI > Save. Yahin "Cash nikala" aur "Cash dala" bhi likhiye. Galat entry din band hone se pehle cancel ho sakti hai. Ye tab sirf malik ko dikhta hai.
- **Din band karna:** raat ko Din band khol kar galle ke note ginkar likhiye > "Din band karein" > "Haan, band karein". Phir dikhta hai kitna hona chahiye tha aur kitna kam ya zyada hai.
  - Pehli baar likhiye ki subah galle mein kitna cash tha. Uske baad har din pichhli ginti se shuru hota hai.
  - Ginti ke baad galle se paisa nikalein to "Cash nikala" mein likhiye, warna agle din utna kam dikhega.
- **Backup:** Settings > Excel backup, hafte mein ek baar.
- **Password bhool gaye:** login par "Password bhool gaye?" > email > "Link bhejein". Email ka link kholkar naya password banaiye, phir har phone par dobara login karna hoga. Link ek hi baar chalta hai. Email na aaye to spam folder dekhiye, phir upar ka setup.

## Code
| Kahan | Kya |
|---|---|
| `supabase/schema.sql` | Tables, permission, aur stock-bill-wapsi ka saara hisaab |
| `supabase/002_din_band.sql` | Kharcha, din band, aur hisaab mein kharcha |
| `supabase/003_maal_scan.sql` | Naya barcode scan karke stock mein jodna |
| `supabase/004_staff_rok.sql` | Staff ki rok: kaun sa kaam sirf malik kare |
| `src/lib/receive.ts` | Scan ki line: net na ho to phone mein rakhna, baad mein bhejna |
| `src/lib/bill.ts` | Screen par total, discount aur wapsi ka hisaab |
| `src/lib/backend.ts` | Supabase se baat |
| `src/screens/Password.tsx` | Password bhoolne par link aur naya password |
| `src/screens/` | Har screen |
| `tests/` | `npm test` |
