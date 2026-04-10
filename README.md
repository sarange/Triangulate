# Triangulate

**Triangulate** is a modern, open-source web application designed for fast and accurate triangulation of positions using geodesic math. Whether you're working with point-to-point lines or azimuth bearings, Triangulate provides a high-performance interactive map to visualize and solve your positioning problems.

![Modern Dark UI](https://img.shields.io/badge/UI-Modern%20Dark-blueviolet)
![Responsive](https://img.shields.io/badge/Platform-Desktop%20%26%20Mobile-green)
![License](https://img.shields.io/badge/License-GPLv3-blue)

## Features

- **Multi-Mode Triangulation**:
  - **Point-to-Point**: Define rays that start at Point A and shoot through Point B.
  - **Azimuth**: Define rays from a point following a specific compass bearing.
- **Dynamic Solvers**:
  - **2 Lines**: Instantly calculates the exact intersection point.
  - **3+ Lines**: Employs **Welzl's Algorithm** to calculate the **Minimum Enclosing Circle** of all intersections, providing an error area for overlapping data.
- **High-Precision Mapping**:
  - Powered by **Leaflet** and **OpenStreetMap**.
  - Uses **Web Mercator (EPSG:3857)** projection for visual consistency and accurate planar intersections.
  - Geodesic destination calculations for accurate azimuth projection.
- **Responsive & Modern**:
  - Optimized for both PC and mobile browsers.
  - Smooth text-based coordinate entry for easy copy-pasting and manual adjustment.
  - Real-time "Click-to-Set" map interactions.

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (v16.x or later)
- npm or yarn

### Installation

1. Clone the repository:

   ```bash
   git clone https://github.com/your-username/triangulate.git
   cd triangulate
   ```

2. Install dependencies:

   ```bash
   npm install
   ```

3. Start the development server:

   ```bash
   npm run dev
   ```

4. Build for production:

   ```bash
   npm run build
   ```

## Tech Stack

- **Framework**: [React](https://reactjs.org/) with [TypeScript](https://www.typescriptlang.org/)
- **Build Tool**: [Vite](https://vitejs.dev/)
- **Mapping**: [Leaflet](https://leafletjs.com/) & [React-Leaflet](https://react-leaflet.js.org/)
- **Projections**: [Proj4js](http://proj4js.org/)
- **Icons**: [Lucide React](https://lucide.dev/)

## How to Use

1. Click **"Add Line"** or **"Add Azimuth"** in the sidebar.
2. Enter coordinates manually into the text fields OR click the **"Set"** button and then click anywhere on the map.
3. For Azimuth mode, enter the bearing in degrees (0-360).
4. The map will automatically draw the infinite rays and calculate the results.
5. If more than 2 lines are present, a red circle will appear representing the area containing all possible intersections.

## Contributing

Contributions are what make the open-source community such an amazing place to learn, inspire, and create. Any contributions you make are greatly appreciated.

## License

Distributed under the GPLv3 License. See `LICENSE` for more information.
