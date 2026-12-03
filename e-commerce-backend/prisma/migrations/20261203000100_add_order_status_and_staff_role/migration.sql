CREATE TYPE "UserRole" AS ENUM ('customer', 'staff');

CREATE TYPE "OrderStatus" AS ENUM (
    'confirmed',
    'processing',
    'shipped',
    'delivered',
    'cancelled'
);

ALTER TABLE "User"
ADD COLUMN "role" "UserRole" NOT NULL DEFAULT 'customer';

ALTER TABLE "Order"
ADD COLUMN "status" "OrderStatus" NOT NULL DEFAULT 'confirmed';
