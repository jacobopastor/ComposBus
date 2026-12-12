# Design system

## Direction

ComposBus uses the visual language of a printed local timetable and a classic transport ticket: warm paper surfaces, restrained route markings, editorial serif headings and compact mono labels. It should feel calm, local and practical.

## Colour tokens

| Token | Light | Use |
|---|---|---|
| Paper | `#F5F1E8` | Main canvas |
| Paper deep | `#E8E1D3` | Secondary surfaces |
| Sage | `#718574` | Primary route and map accent |
| Dusty blue | `#718C9E` | Secondary information |
| Terracotta | `#B97865` | Selected and beta state |
| Charcoal | `#343E3C` | Primary text |
| Muted green-grey | `#65756C` | Supporting text |
| Warm grey | `#DCD6CA` | Borders |

Dark mode uses warm charcoal and muted green surfaces with soft off-white text. The map style remains provider-rendered and is not altered with a contrast-reducing CSS filter.

## Typography

The system uses platform sans-serif text for interface controls, Georgia for editorial headings and a system monospace stack for small data labels. Tabular figures should be used for arrival values when a verified provider is connected.

## Layout

- Desktop: map and information panel side by side, with search above the map.
- Mobile: map first, information panel below it, persistent bottom navigation, safe-area padding.
- Interactive targets have a minimum 44 CSS pixel height where practical.
- Reduced-motion preferences are respected.
- The map remains independently usable when the transport provider is unavailable.

## Map

The initial map uses OpenFreeMap's Positron vector style with MapLibre GL JS. MapLibre displays required OpenFreeMap, OpenMapTiles and OpenStreetMap attribution from the style. No vehicle or stop markers are shown until verified source data exists.

## Voice

Arrival and tracking states must clearly identify whether information is live, scheduled, stale, estimated or unavailable. The beta panel keeps a permanent warning that estimated positions may differ from actual vehicle positions.

