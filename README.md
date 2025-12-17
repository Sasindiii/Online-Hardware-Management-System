# 🛠️ Smart Hardware Management System

A comprehensive full-stack web application for managing a smart hardware shop with online ordering, payment processing, inventory management, and customer service features.

## 📋 Features

### 🛒 Customer Features
- **Product Browsing**: View and search hardware products with detailed information
- **Shopping Cart**: Add items to cart with quantity management
- **Online Ordering**: Place orders with multiple payment options
- **Stripe Payment Integration**: Secure online payment processing
- **Order Tracking**: View order history and status updates
- **Refund Requests**: Request refunds for purchased items with conversation tracking
- **Product Reviews**: Leave reviews and ratings for products
- **Receipt Generation**: Download payment receipts

### 👨‍💼 Admin Features
- **Dashboard**: Comprehensive overview with sales analytics
- **Product Management**: Add, update, and delete products
- **Order Management**: Process and update order statuses
- **Refund Management**: Review and respond to customer refund requests
- **Review Moderation**: Approve, reply to, or delete product reviews
- **User Management**: Manage customer and supplier accounts
- **Payment Tracking**: Monitor online and slip-based payments
- **Supplier Orders**: Manage orders placed to suppliers
- **Financial Reports**: Generate and view finance reports
- **Real-time Notifications**: Socket.io-based notification system

### 🏢 Supplier Features
- **Product Listing**: Add products to the marketplace
- **Order Notifications**: Receive notifications for new orders
- **Payment Slip Upload**: Submit payment slips for verification

### 👥 Staff Features
- **Role-based Access Control**: Different dashboards for Finance, Inventory, Sales, and Customer Care managers
- **Attendance Tracking**: Employee attendance management
- **Permission Management**: Granular permission system

## 🏗️ Tech Stack

### Frontend
- **React** - UI library
- **React Router** - Navigation
- **Context API** - State management
- **Stripe.js** - Payment processing
- **Socket.io Client** - Real-time updates
- **CSS3** - Styling

### Backend
- **Node.js** - Runtime environment
- **Express.js** - Web framework
- **MongoDB** - Database
- **Mongoose** - ODM
- **JWT** - Authentication
- **Bcrypt** - Password hashing
- **Stripe** - Payment gateway
- **Socket.io** - Real-time communication
- **Multer** - File uploads

## 📁 Project Structure

```
Smart_Hardware-master/
├── backend/
│   ├── Controlers/          # Business logic
│   ├── Model/               # Mongoose schemas
│   ├── Route/               # API routes
│   ├── middleware/          # Auth & permissions
│   ├── scripts/             # Utility scripts
│   ├── uploads/             # Uploaded files
│   └── app.js               # Express app setup
├── frontend/
│   ├── public/              # Static assets
│   └── src/
│       ├── components/      # React components
│       ├── utils/           # Helper functions
│       └── App.js           # Main app component
└── docker-compose.yml       # Docker configuration
```

## 🚀 Getting Started

### Prerequisites
- Node.js (v14 or higher)
- MongoDB (local or Atlas)
- npm or yarn
- Stripe account (for payment processing)

### Installation

1. **Clone the repository**
   ```bash
   git clone https://github.com/Sasindiii/Online-Hardware-Management-System.git
   cd Online-Hardware-Management-System
   ```

2. **Backend Setup**
   ```bash
   cd backend
   npm install
   ```

   Create a `.env` file in the backend directory:
   ```env
   MONGODB_URI=your_mongodb_connection_string
   JWT_SECRET=your_jwt_secret_key
   STRIPE_SECRET_KEY=your_stripe_secret_key
   STRIPE_WEBHOOK_SECRET=your_stripe_webhook_secret
   PORT=5000
   ```

3. **Frontend Setup**
   ```bash
   cd ../frontend
   npm install
   ```

   Create a `.env` file in the frontend directory:
   ```env
   REACT_APP_API_URL=http://localhost:5000
   REACT_APP_STRIPE_PUBLISHABLE_KEY=your_stripe_publishable_key
   ```

4. **Initialize Admin User** (Optional)
   ```bash
   cd ../backend
   node setup-admin.js
   ```

### Running the Application

1. **Start Backend Server**
   ```bash
   cd backend
   npm start
   ```
   Server runs on `http://localhost:5000`

2. **Start Frontend Development Server**
   ```bash
   cd frontend
   npm start
   ```
   Application opens at `http://localhost:3000`

### Using Docker (Optional)

```bash
docker-compose up
```

## 🔑 User Roles & Permissions

### Admin
- Full system access
- User management
- Product & order management
- Financial reports
- System configuration

### Customer Care Manager
- Review management
- Refund handling
- Customer support

### Finance Manager
- Payment verification
- Financial reports
- Transaction tracking

### Inventory Manager
- Product management
- Stock tracking

### Sales Manager
- Order processing
- Sales analytics

### Supplier
- Product listing
- Order notifications
- Payment submissions

### Customer
- Product browsing
- Order placement
- Reviews & refunds

## 📡 API Endpoints

### Authentication
- `POST /api/users/signup` - User registration
- `POST /api/users/login` - User login

### Products
- `GET /api/products` - Get all products
- `GET /api/products/:id` - Get product details
- `POST /api/products` - Create product (Admin)
- `PUT /api/products/:id` - Update product (Admin)
- `DELETE /api/products/:id` - Delete product (Admin)

### Orders
- `GET /api/orders` - Get user orders
- `POST /api/orders` - Create order
- `PUT /api/orders/:id` - Update order status (Admin)
- `PUT /api/orders/cancel/:id` - Cancel order

### Payments
- `POST /api/payments/stripe/create-checkout-session` - Create Stripe session
- `POST /api/payments/stripe/record-session` - Record payment
- `POST /api/payments/slip` - Upload payment slip

### Refunds
- `GET /api/refunds/mine` - Get user refunds
- `POST /api/refunds` - Create refund request
- `POST /api/refunds/:id/reply` - Add message to refund

### Reviews
- `GET /api/reviews/product/:id` - Get product reviews
- `POST /api/reviews` - Submit review
- `PUT /api/reviews/:id` - Update review (Admin)
- `DELETE /api/reviews/:id` - Delete review (Admin)

## 🎨 Key Components

### Customer Components
- `CustomerOrders` - Order history with refund eligibility
- `Cart` - Shopping cart management
- `Checkout` - Order placement with payment selection
- `MyRefunds` - Refund request tracking
- `ProductReviews` - Product review system

### Admin Components
- `AdminDashboard` - Main admin interface
- `AdminOrders` - Order management
- `AdminRefunds` - Refund request handling
- `AdminReviews` - Review moderation
- `SalesAnalytics` - Real-time sales dashboard
- `FinanceConsole` - Financial management

## 🔒 Security Features

- JWT-based authentication
- Password hashing with bcrypt
- Role-based access control (RBAC)
- Permission-based route protection
- Input validation and sanitization
- Secure payment processing with Stripe

## 📊 Validation System

### Payment Validations
- User authentication required
- Valid MongoDB ObjectIds for orders and products
- Metadata validation (orderId, userId, pendingOrder)
- Order ownership verification
- Duplicate request prevention

### Refund Validations
- Reason required (max 300 characters)
- Message optional (max 1000 characters)
- Status enum validation (pending, processing, accepted, declined)
- Order must be confirmed and paid online
- User must own the order
- No duplicate active refund requests
- Permission checks for status changes

### Review Validations
- User must have purchased the product
- Rating required (1-5 stars)
- Content validation (max length)
- Duplicate review prevention

## 🧪 Testing

Run backend tests:
```bash
cd backend
node test-system.js
```

## 📝 Documentation

- [Quick Start Guide](QUICK_START.md)
- [Finance Reports Feature](FINANCE_REPORTS_FEATURE.md)
- [System Test Report](SYSTEM_TEST_REPORT.md)
- [Backend Reports Documentation](backend/README_REPORTS.md)

## 🤝 Contributing

Contributions are welcome! Please follow these steps:

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/AmazingFeature`)
3. Commit your changes (`git commit -m 'Add some AmazingFeature'`)
4. Push to the branch (`git push origin feature/AmazingFeature`)
5. Open a Pull Request

## 📄 License

This project is licensed under the MIT License.

## 👨‍💻 Author

**Sasindi**
- GitHub: [@Sasindiii](https://github.com/Sasindiii)

## 🙏 Acknowledgments

- Stripe for payment processing
- MongoDB Atlas for database hosting
- React team for the amazing framework
- All contributors and supporters

## 📞 Support

For issues and questions:
- Open an issue on GitHub

---

⭐ Star this repo if you find it helpful!
