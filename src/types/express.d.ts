import { User} from "./user.types";

//Add this to types used across
declare global{
    //defines the shape of the request
    namespace Express {
        export interface Request {
            user?:User;
        }
    }
}
export{}