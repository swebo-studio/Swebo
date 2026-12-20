-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "autoHfd" BOOLEAN,
ADD COLUMN     "manual" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "paymentMethod" TEXT;
