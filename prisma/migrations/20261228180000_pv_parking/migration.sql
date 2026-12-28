-- An approved PV is parked (and unparked) from its Parking & clearing window
-- once every invoice has a document number; both go on its timeline.

-- AlterEnum
ALTER TYPE "ApprovalEventKind" ADD VALUE 'PARKED';
ALTER TYPE "ApprovalEventKind" ADD VALUE 'UNPARKED';
