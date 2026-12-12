# Acehub

A web-based faculty scheduling system that generates class schedules and exports them to **Excel format**.
This project uses **React**, **TailwindCSS**, and **ExcelJS** to create an interactive interface and automatically generate formatted schedule spreadsheets.

---

# Technologies Used

This project was built using the following stack, libraries, and infrastructure:

### **Framework & UI Libraries**
* **Tailwind CSS** – Utility-first CSS framework
* **Flowbite** – UI component library built on top of Tailwind CSS
* **Flowbite React** – Interactive React components powered by Flowbite
* **React Icons** – Icon library for React applications

### **Database & Infrastructure**
* **PostgreSQL** – Relational database management system
* **Neon** – Serverless PostgreSQL database cloud platform
* **Azure** – Microsoft authentication and single sign-on (SSO) integration

### **Package Manager**
* **npm** – Node Package Manager (v12.0.2)

---

# Prerequisites

Before running the project, make sure you have:

* **Node.js installed**
* **npm version 12.0.2 or newer**

Check your npm version:

```bash
npm -v
```

---

## Getting Started

Follow these steps to set up and run the project locally.

### Prerequisites
Make sure you have the following installed on your machine:
* [Node.js](https://nodejs.org/) (v20 or higher recommended)
* [Git](https://git-scm.com/)

# Installation

Clone the repository:

```bash
git clone https://github.com/kanaiv/acehub-sti.git
```

Go into the project directory:

```bash
cd acehub-sti
```

Install project dependencies:

```bash
npm install
```

---

# Install Required Libraries

If installing manually, install the required packages using:

### TailwindCSS & Tailwind-Scrollbar

```bash
npm install tailwindcss @tailwindcss/postcss postcss tailwind-scrollbar
```

### Flowbite & Flowbite React

```bash
npm install flowbite flowbite-react
```

---

### ExcelJS & FileSaver.js

```bash
npm install exceljs file-saver
```

---

### File-Type

```bash
npm install file-type   
```

---

### React Icons

```bash
npm install react-icons
```

---

### Postgres

```bash
npm install postgres
```

---

### AWS-SDK client-s3

```bash
npm install @aws-sdk/client-s3
```

---

### Azure

```bash
npm install @azure/msal-react @azure/msal-browser
```

---

## Philippine Holiday Calendar

Philippine public holidays are retrieved from the [Nager Holidays API](https://nagerholidays.com/api/v4/Holidays/PH). No API key is required.

## Superadmin Login Configuration

Local superadmin sign-in requires these server-only environment variables:

- `SUPERADMIN_AUTH_SECRET`: a stable secret of at least 32 bytes, used for password hashing and signing the `HttpOnly` session cookie. Keep it unchanged while existing superadmin passwords are in use.
- `SUPERADMIN_BOOTSTRAP_PASSWORD`: a private initial password of at least 12 characters, used only when the superadmin table is empty.
- `SUPERADMIN_BOOTSTRAP_USERNAME`: optional initial user ID; defaults to `superadmin`.

The first superadmin is created only when the table is empty and the submitted credentials match the configured bootstrap credentials. Do not use a public default password or commit secret values to source control.