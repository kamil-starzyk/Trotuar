# Trotuar – edytor danych

Przeglądarkowy edytor plików JSON z `data/` (głównie `data/init/demo.json`).

```
py editor/server.py          # otwiera http://localhost:8765
py editor/server.py --port 9000 --no-browser
```

Tylko biblioteka standardowa Pythona, bez npm i bez budowania.

## Najważniejsza zasada: minimalny diff

Edytor nie serializuje całego pliku od nowa. Źródłem prawdy jest **tekst pliku**:
każda zmiana jest zamieniana na najmniejszą możliwą podmianę fragmentu tekstu
(`web/js/jsonsrc.js`). Formatowanie, kolejność kluczy, końce linii (CRLF),
nietypowe odstępy (`"stamina_max":100`) i zapis liczb zostają nietknięte.
Zmiana opisu przedmiotu daje w `git diff` dokładnie jedną linię.

- **Zmiany +a −r** (górny pasek) pokazuje diff względem pliku na dysku przed zapisem.
- Zapis jest odrzucany, jeśli plik zmienił się na dysku od wczytania.
- Poprzednia wersja trafia do `editor/.backups/` (ostatnie 30, ignorowane przez git).
- Ctrl+S zapisuje, Ctrl+Z / Ctrl+Y cofają i ponawiają (poza polami tekstowymi).

## Widoki

- **Mapa**: siatka pól jednej warstwy (z) i obok trójwymiarowy stos wszystkich warstw
  z „szybami” dla wyjść u/d. Klik w łącznik między polami dodaje lub usuwa wyjście
  w obie strony. Pomarańczowy łącznik oznacza wyjście jednokierunkowe, czerwony
  wyjście donikąd, fioletowa przerywana ramka tajne przejście. Klik w puste
  miejsce pozwala utworzyć pole. „Cień warstwy niżej” pokazuje, co leży pod spodem.
  Tryb „maluj obszar” edytuje `areas`. Strzałki przesuwają zaznaczenie, PgUp/PgDn zmieniają warstwę.
- **Postacie / Gracz**: pełny formularz, w tym drzewo rozmowy, harmonogram,
  sloty („załóż z ekwipunku”), handel i przepisy.
- **Przedmioty**: biblioteka wszystkich przedmiotów z całego pliku. „Kopiuj”
  wkłada przedmiot do schowka edytora, a przy każdej liście przedmiotów pojawia się
  „📋 Wklej”. Można edytować wszystkie identyczne kopie naraz albo ujednolicić warianty.
- **Problemy**: walidator oparty na kodzie gry (brakujące klucze z `from_dict`,
  wyjścia na nieistniejące pola, zduplikowane `mob_id` / id urządzeń, złe typy
  aktywności, `coupled_utility` spoza pola, nieistniejące zadania, kamienie milowe
  i obszary, godziny harmonogramu w złym formacie…). Przycisk
  „Wczytaj plik kodem gry” uruchamia prawdziwe `Player/World/Quest.from_dict`
  i `to_dict` na bieżącej, niezapisanej wersji.
- **Surowy JSON**: dostęp do dowolnego fragmentu pliku.

## Gdy zmienia się gra

Wiedza o modelu danych jest w `web/js/model.js` (typy aktywności, wymagane pola,
kierunki…), a reguły walidacji w `web/js/validate.js`.

Test silnika (minimalne diffy na prawdziwym `demo.json`):

```
node editor/tests/jsonsrc.test.mjs
```
