# Python Weather Dashboard

A responsive weather dashboard built with Python, Flask, HTML, CSS, and JavaScript. The application retrieves current weather conditions and a five-day forecast using the Open-Meteo API.

The dashboard features dynamic weather-themed backgrounds, interactive city search, custom weather icons, and a responsive interface designed for desktop, tablet, and mobile devices.

The production application uses a Cloudflare Worker as an authenticated API proxy, providing caching, persistent rate limiting, and automatic cooldown protection to improve reliability and reduce unnecessary external API requests.

## Live Demo

Try the Weather Dashboard online:

[Launch Weather Dashboard](https://weather-dashboard-n5no.onrender.com)

## Features

- **Current Weather:** Displays temperature, weather conditions, humidity, and wind speed.
- **5-Day Forecast:** Shows daily weather conditions and high and low temperatures.
- **City Autocomplete:** Search for cities and states with interactive location suggestions.
- **Accurate Locations:** Uses latitude and longitude coordinates to retrieve weather for the selected city.
- **Dynamic Backgrounds:** Automatically switches between sunny, cloudy, rainy, and snowy backgrounds based on current weather conditions.
- **Custom Weather Icons:** Displays SVG icons for different weather conditions.
- **Error Handling:** Provides a custom error page for invalid locations, including spelling suggestions when available.
- **Responsive Design:** Supports desktop, tablet, and mobile screen sizes.

## API Protection and Reliability

- **Authenticated API Proxy:** Routes production weather and geocoding requests through a Cloudflare Worker.
- **Weather Caching:** Caches successful weather responses for up to 15 minutes.
- **Geocoding Caching:** Caches successful location lookup responses for up to 24 hours.
- **Global Rate Limiting:** Limits outgoing Open-Meteo requests across all website visitors.
- **Persistent Request Counters:** Uses Cloudflare Durable Objects and SQLite storage to preserve rate-limit counters across restarts.
- **Automatic Cooldown:** Temporarily suspends outgoing API requests when Open-Meteo returns an HTTP 429 response.
- **Secure Credential Management:** Stores authentication credentials outside the source code using environment variables and Cloudflare secrets.
- **Dedicated Health Endpoint:** Allows Render to monitor application availability without requesting external weather data.
- **On-Demand Requests:** Retrieves weather information when needed instead of continuously polling external APIs.

### API Rate Limits

| Time Period | Maximum Outgoing Requests |
|---|---:|
| Per Minute | 60 |
| Per Hour | 500 |
| Per Day | 2,000 |

Cached responses can be returned without consuming the outgoing API request allowance.

These protections reduce the likelihood of exceeding external API limits but cannot guarantee uninterrupted upstream availability.

## Technologies Used

| Technology | Purpose |
|---|---|
| Python | Backend application logic |
| Flask | Web framework and routing |
| HTML5 | Page structure |
| CSS3 | Styling, responsive layouts, and weather themes |
| JavaScript | Interactive city search, autocomplete, and API proxy logic |
| Open-Meteo API | Weather forecasts and geocoding |
| Requests | HTTP requests to external APIs |
| Jinja2 | Dynamic HTML templates |
| Cloudflare Workers | Authenticated API proxy and caching |
| Cloudflare Durable Objects | Persistent global rate limiting |
| SQLite | Request counter and cooldown storage |
| Wrangler | Cloudflare development, testing, and deployment |
| Gunicorn | Production WSGI server |
| Render | Production application hosting |
| Git and GitHub | Version control and source code management |

## Screenshots

### Weather Dashboard

![Weather Dashboard](screenshots/HomePage.png)

### Weather Dashboard Showing Autocomplete

![Weather Dashboard Autocomplete](screenshots/HomePageShowingAutocomplete.png)

### Additional Weather Conditions

![Weather Conditions](screenshots/AdditionalWeatherConditions.png)

### City Not Found Page

![City Not Found](screenshots/CityNotFound.png)

### City Not Found With Misspelling Page

![City Not Found Misspelling Page](screenshots/CityNotFoundWithMissSpelling.png)

### Mobile View

![Mobile View](screenshots/MobileView.png)

## System Architecture

```text
Website Visitor
       |
       v
Render (Flask / Gunicorn)
       |
       | Authenticated HTTP Request
       v
Cloudflare Worker
       |
       +-- Authentication
       +-- Response Cache
       +-- Persistent Rate Limiter
       +-- Automatic Cooldown
       |
       | Request When Fresh Data Is Needed
       v
Open-Meteo API
```

Render health checks are handled separately through the `/health` endpoint and do not generate external API requests.

## Project Structure

```text
Weather Dashboard/
├── app.py
├── weather.py
├── README.md
├── requirements.txt
├── .gitignore
├── cloudflare-worker/
│   ├── worker.js
│   ├── wrangler.jsonc
│   ├── test-worker.js
│   └── wrangler.test.jsonc
├── templates/
│   ├── index.html
│   └── error.html
├── static/
│   ├── css/
│   │   └── style.css
│   └── images/
│       ├── sunny.png
│       ├── cloudy.png
│       ├── rainy.png
│       └── snowy.png
└── screenshots/
    └── Project screenshots
```

Local secret files and Cloudflare runtime data are excluded from version control.

## Installation

### 1. Clone the Repository

```bash
git clone https://github.com/Zacharycoo/weather-dashboard.git
cd weather-dashboard
```

### 2. Install Dependencies

Make sure Python is installed, then run:

```bash
pip install -r requirements.txt
```

### 3. Run the Application

```bash
python app.py
```
### 4. Open the Local Dashboard

After starting the Flask application, open your browser and visit:

http://127.0.0.1:5000

This address only works while the application is running on your local computer.

To access the publicly hosted version without installing or running the application, visit:

[Launch Live Weather Dashboard](https://weather-dashboard-n5no.onrender.com)

Local development uses the Open-Meteo API directly when neither proxy environment variable is configured. A Cloudflare account or production authentication token is not required to run the application locally.

## Production Configuration

The production application is hosted on Render using Gunicorn.

The following environment variables enable the Cloudflare API proxy:

| Environment Variable | Purpose |
|---|---|
| `WEATHER_PROXY_URL` | Base URL of the deployed Cloudflare Worker |
| `PROXY_SECRET` | Private authentication token shared between Render and Cloudflare |

The authentication token is stored as a Cloudflare Worker secret and a Render environment variable.

Production credentials must never be committed to GitHub.

### Production Start Command

```bash
gunicorn app:app
```

### Health Check Endpoint

```text
/health
```

The health endpoint returns HTTP 200 without making external API requests.

## How It Works

1. The user enters a city name or selects a location from autocomplete suggestions.
2. The application obtains the selected location's latitude and longitude.
3. In production, Flask sends authenticated requests through the Cloudflare Worker.
4. The Worker checks whether a cached response is available.
5. If fresh data is needed, the Worker checks the persistent rate limiter and cooldown status before contacting Open-Meteo.
6. Successful API responses are cached and returned to Flask.
7. The application processes current conditions and forecast data.
8. Jinja2 renders the weather information into the dashboard.
9. The interface displays weather-specific icons and automatically selects the appropriate background.

If a location cannot be found, the application displays a custom error page with a possible spelling correction when one is available.

## Testing and Validation

A separate Cloudflare Worker test harness is included to validate the rate-limiting system without consuming live weather API requests during isolated limiter tests.

| Test | Result |
|---|---|
| Normal request handling | Passed |
| Cache behavior | Passed |
| Per-minute rate limit | Passed |
| Per-hour rate limit | Passed |
| Per-day rate limit | Passed |
| Expired request counter cleanup | Passed |
| Cooldown enforcement | Passed |
| Automatic cooldown recovery | Passed |
| Cooldown persistence after restart | Passed |
| Request counter persistence after restart | Passed |

The production deployment was also validated through successful website requests, Render health checks, and Cloudflare traffic metrics.

## API

This project uses the free [Open-Meteo API](https://open-meteo.com/) for weather data and location lookup.

Production requests are routed through Cloudflare to reduce unnecessary API usage and improve application reliability.

## Future Improvements

- Add additional weather information, such as sunrise and sunset times.
- Allow users to save favorite cities.
- Add an hourly weather forecast.
- Provide temperature unit switching between Fahrenheit and Celsius.
- Implement per-visitor rate limiting.
- Add autocomplete request debouncing.
- Provide clearly labeled cached weather data when the upstream API is temporarily unavailable.

## Author

**Zachary McCarrell**

Computer Science Student | Aspiring Software Developer

Built as a software development portfolio project.
