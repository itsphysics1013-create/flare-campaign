# The Flare relay

A small message relay for the DM page and the players' phones. It keeps messages in memory for 12 hours and cannot read them (they are encrypted in the browser).

Render settings: Root Directory `relay`, Build Command `pip install -r requirements.txt`, Start Command `uvicorn app:app --host 0.0.0.0 --port $PORT`, Health Check Path `/health`.
