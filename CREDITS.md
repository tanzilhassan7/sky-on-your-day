# Data & Asset Credits

## Astronomical Catalogs & Datasets

### 1. HYG Stellar Database (v4.1)
- **Source**: Astronexus HYG Database — https://github.com/astronexus/HYG-Database (`hyg/CURRENT/hygdata_v41.csv`)
- **License**: Creative Commons Attribution-ShareAlike 4.0 International (**CC BY-SA 4.0**) — https://creativecommons.org/licenses/by-sa/4.0/
- **Modifications / Filtering Applied**:
  - Dropped the Sun (`id = 0`).
  - Filtered to stars visible to the unaided eye (`mag <= 6.5`).
  - Exported a compact subset of fields (`ra` in hours, `dec` in degrees, `mag`, `ci` B-V color index, `proper` name, `hip` catalog ID) into `src/data/stars.json`.

### 2. d3-celestial (Constellation Lines, Metadata, Milky Way Outlines)
- **Source**: Olaf Frohn, `d3-celestial` — https://github.com/ofrohn/d3-celestial (`data/constellations.lines.json`, `data/constellations.json`, `data/mw.json`)
- **Modifications**: Negative longitudes (`-180..0`) were shifted by `+360` into `[0, 360)` Right Ascension degrees, and constellation line segments crossing the `0/360` meridian were split cleanly at the seam.
- **License**: **BSD-3-Clause** (full license text included below):

```text
Copyright (c) 2015, Olaf Frohn
All rights reserved.

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

### 3. NASA SVS Deep Star Maps 2020 (Milky Way Map)
- **Source**: NASA Scientific Visualization Studio (`SVS-4851`) — https://svs.gsfc.nasa.gov/4851 (`milkyway_2020_4k.exr`, celestial ICRF/J2000 equatorial projection, converted to 2K WebP for fast initial load)
- **Credit**: NASA/Goddard Space Flight Center Scientific Visualization Studio; Gaia DR2: ESA/Gaia/DPAC
- **Usage Guidelines**: Used under NASA Media Usage Guidelines (publicly available NASA scientific visualizations may be reproduced with source credit and without implying NASA endorsement or using NASA insignia/seal/logotype).

## Geocoding & Ephemeris

### 4. Open-Meteo Geocoding API
- **Source**: Open-Meteo Geocoding API — https://open-meteo.com/en/docs/geocoding-api (powered by GeoNames)
- **License**: Attribution 4.0 International (CC BY 4.0) for non-commercial / open API use — https://open-meteo.com/en/terms

### 5. Astronomy Engine
- **Source**: Don Cross, `astronomy-engine` — https://github.com/cosinekitty/astronomy
- **License**: MIT License

### 6. Typography
- **Cormorant Garamond** & **IBM Plex Mono** (self-hosted `.woff2` files in `src/app/fonts/`)
- **License**: SIL Open Font License 1.1 (OFL-1.1)

## Reference Templates
- None used yet. Any borrowed assets added under `/references` will be license-verified and recorded here.
