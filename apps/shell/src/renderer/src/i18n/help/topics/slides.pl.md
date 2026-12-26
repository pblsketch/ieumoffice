# Slides: prezentacje

Slides to edytor prezentacji: otwiera i zapisuje pliki .pptx.

**Recenzja → Hasło otwarcia** (`.pptx`). Zmiany zostaną zastosowane po zapisaniu. Zapisane wcześniej kopie zachowają dotychczasowe hasła.

## Interfejs

- **Wstążka**: karta Narzędzia główne mieści wstawianie i formatowanie (ramka tekstowa/kształt/obraz/tabela/wykres), czcionkę i akapit, wyrównanie i rozmieszczenie (kolejność, wyrównanie, rozkład).
- **Pasek miniatur** (po lewej): kliknij, aby przełączyć, przeciągnij, aby zmienić kolejność, menu kontekstowe dla nowego/duplikacji/usunięcia.
- **Obszar roboczy**: edycja WYSIWYG; przeciąganie, uchwyty skalowania, prowadnice.
- **Notatki**: notatki prelegenta dla każdego slajdu, zachowywane podczas eksportu.

- **Komentarze**: komentarze przeglądowe są zapisywane w pptx. Okienko komentarzy domyślnie pokazuje bieżący slajd; przełącz na **Wszystkie strony**, aby zobaczyć komentarze całej prezentacji, a AI odczyta je na żądanie.

## Karty wstążki

Pasek kart (w systemie macOS zaczyna się od Narzędzia główne; w Windows dochodzi karta Plik):

- **Narzędzia główne**: schowek, slajdy i układy, czcionka i akapit, wyrównanie i rozmieszczenie, wyszukiwanie. Mały przycisk na końcu grup czcionki i akapitu otwiera pełne okno **Czcionka** lub **Akapit**; w pierwszym czcionkę łacińską i wschodnioazjatycką wybiera się osobno. W **Wklej** ▾ jest **Wklej specjalnie**, a w **Znajdź/Zamień** ▾ jest **Zamień czcionkę**, które wymienia czcionkę w całej prezentacji.
- **Wstawianie**: ramka tekstowa, tabela (z wyborem liczby wierszy i kolumn), obrazy, numer slajdu, przycisk przeskoku (naciśnij go podczas pokazu, aby przejść do wskazanego slajdu) i inne. **Równanie** i **Symbol** trafiają tam, gdzie piszesz.
- **Rysowanie**: **pisak** (rysowanie odręczne na slajdzie, zapisywane jako ślad pisma na stronie) oraz **zaznacznik** (półprzezroczyste, grubsze pociągnięcia), z grubością pisaka; ponowne naciśnięcie narzędzia je anuluje.
- **Projektowanie**: motywy, schemat kolorów i tło; wzorce slajdów i układy.
- **Przejścia**: wybierz, jak pojawia się bieżący slajd. **Opcje efektu** ustala kierunek, a obok są czas trwania i dźwięk. Gdy włączysz **Po**, pokaz po tym czasie sam przechodzi dalej. **Zastosuj do wszystkich** nadaje wszystkim slajdom to samo przejście; **Brak** je usuwa.

![Karta Przejścia](img/slides-transitions.png)

- **Animacje**: efekty **Wejście**, **Wyróżnienie** i **Wyjście** dla zaznaczonych obiektów oraz **Animacja ścieżki**, która prowadzi je wzdłuż ścieżki. **Opcje efektu** ustala kierunek i to, czy tekst pojawia się od razu, czy akapit po akapicie; **Wyzwalacz** uruchamia efekt kliknięciem innego obiektu. **Okienko animacji** pokazuje efekty po kolei wraz z czasami. **Podgląd** odtwarza je na obszarze roboczym; **Brak** je usuwa.

![Karta Animacje](img/slides-animations.png)

Spróbuj: zaznacz ramkę tekstową tytułu ▸ karta Animacje ▸ wybierz efekt wejścia ▸ **Podgląd** odtworzy go na obszarze roboczym.

- **Pokaz slajdów**: rozpocznij od początku lub od bieżącego slajdu, a także ustawienia pokazu. Plik z zapisanymi czasami slajdów przechodzi dalej sam; aby to zmienić, otwórz **Przygotuj pokaz slajdów**.
- **Recenzja**: **nowy komentarz** do bieżącego slajdu (zapisywany w pliku.pptx, widoczny w PowerPoincie). **Autokorekta** określa, co jest poprawiane podczas pisania.
- **Widok**: **Normalny** (miniatury i obszar roboczy), **Widok konspektu** (przeglądanie i przechodzenie według tekstu), **Sortowanie slajdów** (przegląd w siatce, kliknięcie dwukrotnie przechodzi do edycji), **Widok do czytania** (pełny ekran, strona po stronie; Esc wychodzi); ponadto **Wzorzec slajdów**, **Widok prezentera**, **Pokaz niestandardowy** i **Ukryj slajd** oraz przełączniki **Linijka**, **Linie siatki**, **Prowadnice**, **Notatki** i **Okienko miniatur**. Powiększ/pomniejsz/100 % i **Dopasuj do okna** również znajdują się tutaj.
  - Te przełączniki są sesyjne — powracają do wartości domyślnej po ponownym otwarciu aplikacji. Wyjątkami są te, których nie chciałbyś stracić: położenia **prowadnic** są zapisywane wraz z prezentacją, a okienko miniatur pamięta swoją szerokość.
  - **Pokaz niestandardowy** wybiera slajdy odtwarzane w trybie kioskowym i jest zapisywany wraz z prezentacją.

## Pisanie tekstu

- Zacznij wiersz od `- `, `* ` lub `1. `, wpisz tekst i naciśnij Enter: powstanie lista. Backspace na początku pozycji usuwa punktor, a Tab przesuwa ją o poziom w głąb.
- Podczas pisania `1/2` zmienia się w ½, st w `1st` przechodzi do indeksu górnego, `--` staje się myślnikiem, a proste cudzysłowy drukarskimi. Naciśnij od razu Ctrl+Z (⌘Z), aby wrócić do tego, co wpisano. W **Recenzja → Autokorekta** można wyłączyć każdą z tych poprawek.
- W tekście mieszanym czcionka łacińska zmienia tylko litery łacińskie i cyfry; tekst koreański, chiński i japoński zachowuje swoją czcionkę. Czcionka koreańska zmienia jedno i drugie.

## Menu kontekstowe

Menu zależy od miejsca, w którym klikniesz prawym przyciskiem:

- **Na pustej planszy**: nowy slajd (z wyborem układu), wytnij/kopiuj/wklej slajd (także **wklej jako obraz** i **wklej zachowując formatowanie źródłowe**), zduplikuj/ukryj slajd, **dodaj sekcję** (przed), zmiana nazwy sekcji/przesunięcie w górę i w dół/usunięcie/zwinięcie wszystkich/rozwinięcie wszystkich, **formatuj tło** / **zmień obraz tła**, zresetuj układ slajdu.
- **Na zaznaczonym elemencie**: edycja tekstu, hiperłącze, rozmiar i położenie, **wyrównaj** (do lewej/środek w poziomie/do prawej/góra/środek w pionie/dół) i rozkład w poziomie i w pionie, przenieś na wierzch / wyślij na spód, grupuj/rozgrupuj/zgrupuj ponownie, odwróć w poziomie/w pionie, przytnij obraz / zastąp obraz / zapisz jako obraz, zmień kształt, **ustaw jako domyślny kształt**, edytuj punkty; elementy tekstowe dostają też pogrubienie/pochylenie/podkreślenie/wypunktowanie/numerowanie. Podczas edycji tekstu można stąd otworzyć także okna **Czcionka…** i **Akapit…**.
- **Na zaznaczonej tabeli**: wstawianie wierszy i kolumn (powyżej/poniżej/po lewej/po prawej), usuwanie wierszy i kolumn, scalanie / scalanie w prawo / scalanie w dół, dzielenie komórki, **cieniowanie komórki**, zakotwiczenie zawartości komórki (góra/środek/dół).

## Treść

- Ramki tekstowe, kształty (wypełnienie/obrys/cień), obrazy (przytnij/zastąp), tabele, wykresy (kolumnowy/paskowy/liniowy/kołowy..., z edytowalnymi danymi).
- Wzorce slajdów i układy: ujednolicają czcionki, symbole zastępcze i tła; nowe slajdy dziedziczą wybrany układ.
- Kolory i czcionki motywu stosują się zgodnie z motywem.

## Generowanie przez AI

- Kafelek **Slides** na stronie głównej: podaj temat lub konspekt, a AI zbuduje prezentację.
- Gdy nie ma czym tworzyć obrazów (ani planu ChatGPT przez program Codex, ani klucza dostawcy obrazów), AI nie może generować obrazów, a prezentacja korzysta zamiast tego z obrazów znalezionych przez wyszukiwanie obrazów; zobacz [Modele AI i ustawienia](help://ai-models). Gdy połączono Google Antigravity, obrazy można generować także w ramach planu Google AI.
- Dalej możesz dopracowywać materiał panelem AI.
- Prawy przycisk na zaznaczeniu tekstu lub elemencie obraz/wideo/audio ▸ **Ukryj zaznaczenie przed AI** chowa go przed oczami modelu (szczegóły w rozdziale o panelu AI); slajd z ukrytą treścią pomija automatyczne sprawdzanie zrzutem.

- Otwórz **Szablon** w asystencie AI i wyszukaj według nazwy lub filtruj według celu. Obejrzyj slajd tytułowy, treść i tabelę lub diagram, a następnie wybierz **Użyj tego stylu** dla kolejnych slajdów generowanych przez AI.

## Pokaz i eksport

- **Eksportuj jako PDF**: rasteryzacja strona po stronie w ukrytym oknie, z paskiem postępu i zabezpieczeniem czasowym dla dużych prezentacji.
- Eksport obrazów: PNG na stronę.
- Pokaz na pełnym ekranie, tam gdzie dana wersja go udostępnia.

## Zapisywanie

Pełna obsługa pliku.pptx w obie strony: strony nietknięte pozostają identyczne bajt w bajt; notatki, wzorce i adnotacje są zachowywane.
