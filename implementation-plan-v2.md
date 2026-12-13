# Implementation Plan v2: The Sky on Your Day

This replaces the earlier plan. Follow sky-on-your-day-prompt.md for art direction and the banned list.

## Workflow
After each phase: run the app, check it in the browser, run tests and build, show screenshots, commit, push to main (never force push), and stop for approval.

## Technical decisions
- Scaffolding: create Next.js (App Router, TypeScript, Tailwind) in "scaffold-temp", copy into the root without overwriting .git or the .md files, merge its .gitignore entries into the existing one, delete the temp folder.
- Dependencies: next, react, three, @react-three/fiber, @react-three/drei, @react-three/postprocessing, postprocessing, gsap, @gsap/react, zustand, astronomy-engine, luxon, vitest, tsx, required types.
- Time: local date, time and IANA zone to UTC with Luxon. Range 1900-2100. Default 21:00. Handle nonexistent and repeated DST times explicitly.
- Stars: u = (cos d cos a, cos d sin a, sin d), a = raHours * PI/12, d = decDeg * PI/180.
- Sun, Moon, planets: Equator(body, time, observer, false, true).
- Orientation: Rotation_EQJ_HOR gives x=north, y=west, z=zenith. Three.js = (-h.y, h.z, -h.x). So north=-Z, east=+X, zenith=+Y.
- Spin axis: rotate EQJ (0,0,1) the same way (J2000 pole). For the time-travel animation, use the pole of date.
- Fonts: Cormorant Garamond or Fraunces, and IBM Plex Mono.
- Colours: #07080C, #0E1424, #EDE6D6, accent #B89B5E.

## Phase 1: Setup, data, astronomy, tests (no styling)
- Scaffold and configure Vitest.
- Data script: HYG CSV, drop id 0, keep mag <= 6.5, export ra (hours), dec, mag, ci, proper name, hip.
- d3-celestial: constellations.lines.json, constellations.json, mw.json. Convert negative longitudes by adding 360. Handle lines that cross 0/360.
- CREDITS.md: HYG (CC BY-SA 4.0, note that the data was filtered), d3-celestial (BSD-3-Clause, include the licence text), Open-Meteo.
- Modules: time, coordinates, bodies (with Moon phase), skyState (with daytime flag), geocoding (Open-Meteo).
- Tests:
  - Polaris altitude within 1 degree of latitude, northern locations, dates from 2000 onward.
  - Axis mapping, longitude conversion, DST cases, daytime detection.
  - 3 Stellarium cases, without refraction. Mark as pending until I supply values. Never invent them.
- Plain diagnostic page showing computed values.

## Phase 2: Static 3D sky
- Zustand store: date, time, place, caption, daytime override.
- Canvas with dpr [1,2], camera at the origin.
- One Points object for stars; Sun, Moon with correct phase orientation, planets.
- Simple horizon and N/E/S/W markers.
- Check by eye against Stellarium: east must be to the left when facing south, and constellations must not be mirrored.

## Phase 3: Camera, shaders, atmosphere
- Drag to look, wheel/pinch field of view (25-95), damped parallax.
- Star shader: size from magnitude, colour from B-V, twinkle stronger near the horizon.
- Milky Way from mw.json outlines, soft and faint.
- Horizon haze, landscape silhouette, compass ticks.
- Restrained bloom and light grain.

## Phase 4: Input and time travel
- Editorial layout, headline "What was above you?", thin rules, corner data labels.
- Keyboard-accessible form with place search, loading, empty and error states.
- Daytime notice with "Show the stars anyway".
- Shareable URL: date, time, lat, lon, timezone, place, caption.
- GSAP, about 4 s: UI fades back, sky spins about the pole with short trails, date counter rolls, settles exactly on the computed sky. Skippable. Respect prefers-reduced-motion.

## Phase 5: Constellations
- Hover or tap: angular distance from the pointer ray to each great-circle arc segment (not only endpoints), ignoring those below the horizon.
- Draw segments in brass over about 900 ms; reverse on leave.
- Show name and brightest star from the data. Add a fact only if it has a recorded source.

## Phase 6: Poster
- Separate 2D canvas, stereographic, zenith at centre, horizon at the rim.
- Looking-up orientation: North top, East LEFT, South bottom, West right. Add a test.
- Stars, constellation lines, Moon, planets, compass ring; caption, place, date, time, coordinates.
- Ink and Ivory themes. Wait for document.fonts.ready.
- Live preview, 3508 x 4961 PNG download.

## Phase 7: Polish and deploy
- Mobile controls and layout, performance, keyboard and reduced-motion checks.
- Check every screen against the banned list.
- References: use only with a compatible licence, and record in CREDITS.md.
- README with screenshots, maths and credits. Deploy to Vercel.
