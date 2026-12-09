# Comparison with the official calculator

Compared with the official Erasmus+ distance calculator at
https://erasmus-plus.ec.europa.eu/resources-and-tools/distance-calculator.

Both use the same GISCO place data and the same straight-line distance, so for the same place they give
the same distance. The difference is in finding the place.

## How the search differs

Official:
- one search box, no country;
- fetches 50 matches worldwide, then shows only the 10 nearest the map's starting centre (southern Germany),
  ordered by that distance.

This version:
- country first; only places in that country are searched;
- ranked by name match (exact before partial), then place type (city before village);
- also matches local-language names (Wien, Roma, Bruxelles, Žilina) whatever the page language;
- maps GISCO's own country codes (EL for Greece, UK, Kosovo filed under Serbia, overseas territories filed
  under their parent country) so a country filter still finds them;
- retries cleaned-up input ("Monthey 2", "Bergen, Hordaland", "Bergen kommune");
- falls back to the GISCO address register for EU/EFTA places the geocoder misses;
- shows one entry per place (no town/municipality/district duplicates);
- keeps city-states mapped as provinces (Tokyo);
- adds towns for territories missing from GISCO (see below);
- uses the EU Publications Office country list and names; a country's territories (e.g. Aruba for the Netherlands)
  are searched with it, listed after its own places and tagged with the territory's name;
- never picks a place by itself: the user clicks a suggestion or presses Enter on a highlighted one;
- shows the distance only, rounded to the nearest km (half up).

## Results

303 place names, as typed by real users:

| | Official | This version |
|---|---|---|
| Right place first | 124 | 298 |
| Right place lower in the list | 107 | 0 |
| Right place not offered | 72 | 5 |

Of the 72 the official calculator does not offer, this version puts the right place first for 67.
The other 5: 4 places missing from GISCO (Noord, Willemstad, Mahina, Papara; added since, see below)
and one bad reference point (Monthey).

What the official calculator suggests first for some of them:

| Typed | Official first suggestion | Off by |
|---|---|---|
| Skopje | Skopos (EL) | 127 km |
| Wien | Wiendorf (DE) | 703 km |
| Zagreb | Zaręby (PL) | 863 km |
| Roma | Roman (FR) | 1,178 km |
| Riga | Rigas Feraios (EL) | 1,950 km |
| Sevilla | Seisla (DE) | 2,024 km |
| Mersin | Mersini (EL) | 783 km |
| Belgrade | Belgrad (DE) | 1,335 km |
| Bruxelles | Brutelles (FR) | 215 km |
| Graz | Garz (DE) | 763 km |
| Braga | Bragayrac (FR) | 807 km |
| Porto | Porto-Vecchio (FR) | 1,491 km |
| Oslo | Osloß (DE) | 834 km |
| Prague | Präg (DE) | 537 km |
| Bergen (NO) | Bergen (DE) | 1,187 km |
| Salzburg | Salzburg (DE) | 483 km |
| Maribor | Mariaort (DE) | 384 km |

Other places this version finds first: Astana, Tokyo, Vienna, Valletta, La Valletta, Pula, Tromsø, Mwanza,
London, Manchester, Edinburgh, Cardiff, Belfast, Oulu, Turku, Žilina, Brussels.

## Territories missing from GISCO

The GISCO geocoder has no towns for Aruba, Curaçao, Sint Maarten, Bonaire/Sint Eustatius/Saba,
Anguilla, Saint-Barthélemy, Saint-Pierre-et-Miquelon, French Polynesia, New Caledonia,
Wallis and Futuna, Puerto Rico, the US Virgin Islands, Guam, the Cayman Islands, Svalbard,
Hong Kong, Macao, Christmas Island and Norfolk Island, so the
official calculator cannot find e.g. Oranjestad, Noord, Willemstad, Kralendijk, Philipsburg,
Papeete, Mahina, Papara, Nouméa, Matāʻutu, San Juan, Longyearbyen or Hong Kong.

This version adds them from a built-in OpenStreetMap list (see README), merged with GISCO results.

## Not solved

- Places not mapped as a settlement in OpenStreetMap either, e.g. Pos Chiquito (Aruba): pick the nearest listed town.
- Former names, e.g. Nur-Sultan (use Astana).

Method: the official calculator was driven with the default map view; a place counts as found if the
suggestion is in the right country and within 35 km of the reference point (GISCO data).
