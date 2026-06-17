# Development Environment Setup Guide

This guide provides step-by-step instructions for setting up the Pharmacy Stock Transfer Tool for development.

## Prerequisites

- Node.js (16+ recommended) and npm
- Python 3.8+ and pip
- Git

## 1. Clone the Repository

```bash
git clone <repository-url>
cd pharmacy-transfer-tool
```

## 2. Backend Setup (Django)

### Create Virtual Environment

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
```

### Install Dependencies

```powershell
pip install -r stock_transfer_project/requirements.txt
```

### Environment Variables

Copy the example environment file:

```powershell
cp stock_transfer_project/.env.example stock_transfer_project/.env
```

Edit `stock_transfer_project/.env` with your settings (optional for basic setup).

### Database Setup

```powershell
cd stock_transfer_project
python manage.py migrate
```

### Run the Backend

```powershell
python manage.py runserver
```

The API will be available at `http://127.0.0.1:8000/api`.

## 3. Frontend Setup (React)

### Install Dependencies

```powershell
cd dead-stock-tranfer-app
npm install
```

### Environment Variables

Copy the example environment file:

```powershell
cp .env.example .env
```

Edit `.env` if you plan to use Firebase (optional).

### Run the Frontend

```powershell
npm start
```

The app will be available at `http://localhost:3000`.

## 4. Testing with Sample Data

1. Open the app in your browser (`http://localhost:3000`).
2. Switch to Admin mode.
3. Upload `sample-data/sample_sales_data.csv` to populate the database.
4. Switch to User mode, select "Balwyn" as the store.
5. Upload `sample-data/sample_deadstock_data.csv` to see transfer suggestions.

## 5. Development Workflow

- Backend tests: `python manage.py test` (from `stock_transfer_project`)
- Frontend tests: `npm test` (from `dead-stock-tranfer-app`)

## Troubleshooting

- Ensure the virtual environment is activated for backend commands.
- Check that ports 3000 and 8000 are not in use.
- For Firebase features, ensure environment variables are set correctly.

## Optional: Firebase Setup

If you want to enable Firebase features:

1. Create a Firebase project at https://console.firebase.google.com/
2. Enable Authentication and Firestore if needed.
3. Copy the config values to `dead-stock-tranfer-app/.env`.