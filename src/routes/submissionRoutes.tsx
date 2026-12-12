import express, { Response, Request } from "express"
import connectionPool from "../config/database"
import { authenticateToken } from "../middleware/authenticationMiddleware"
import { sendMessage } from "../server"
import { validateFields } from "../middleware/validationMiddleware"
const router = express.Router()

//Creating submission
router.post("/", authenticateToken, validateFields(["projectId", "codeContent"]), async (req: Request, res: Response) => {
    try {
        const project_id = req.body.projectId
        const code_content = req.body.codeContent

        //Check if the project exists 
        const project_results = await connectionPool.query(
            "SELECT id FROM projects WHERE id=$1", [project_id]
        )
        if (project_results.rows.length === 0) {
            res.status(400).json({ message: "Project is not found" })
            return;
        }

        //  Makes the logged in user becomes submitter

        const submitter = (req as any).user!.id

        const createSubmission = await connectionPool.query(
            "INSERT INTO submissions (project_id,submitted_by,code_content) VALUES($1,$2,$3) RETURNING id,project_id,submitted_by,code_content,status,created_at",
            [project_id, submitter, code_content]
        )
        res.status(201).json({ message: "Submission created successfully", submission: createSubmission.rows[0] })
    }
    catch (error) {
        console.log(error)
        res.status(500).json({ message: "Something went wrong" })
    }
})



//Viewing a specific submission by providing id 

router.get("/:id", authenticateToken, async (req: Request, res: Response) => {

    try {
        //receive submission id 

        const submission_id = req.params.id

        //checks if the id it is a number

        if (!Number(submission_id)) {
            res.status(400).json({ message: "Submission id must be a number" })
            return;
        }

        //Checks if there's any submissions with that id 

        const submission_results = await connectionPool.query(
            "SELECT * FROM submissions WHERE id=$1", [submission_id]
        )

        //checks the length of the results if it zero there is no submission with that id 

        if (submission_results.rows.length === 0) {
            res.status(404).json({ message: "No results found for this id " })
            return;
        }
        //show success  results 
        res.status(200).json(submission_results.rows[0])

    }
    catch (error) {
        console.log(error)
        res.status(500).json({ message: "Something went wrong " })
    }
})

//Updating  submission status 

router.patch("/:id/status", authenticateToken, async (req: Request, res: Response) => {

    try {
        const submission_id = req.params.id
        const updateStatus = req.body.status
        //Specify the  allowed values for status 
        const statuses = ["pending", "in_review", "approved", "changes_requested"]

        if (!updateStatus || !statuses.includes(updateStatus)) {
            res.status(400).json({ message: "Status is required and must be either :pending,in_review,approved,changes_requested" })
            return;
        }
        const updatedStatus = await connectionPool.query(
            "UPDATE submissions SET status=$1 WHERE id=$2 RETURNING id,project_id ,submitted_by,code_content, status ", [updateStatus, submission_id]
        )
        if (updatedStatus.rows.length === 0) {
            res.status(404).json({ message: "No submission with id exists" })
            return;
        }

        res.status(200).json({ message: "Submission status updated successfully", submission: updatedStatus.rows[0] })

    }
    catch (error) {
        console.log(error)
        res.status(500).json({ message: "Something went wrong " })
    }
})

//deleting submission

router.delete("/:id", authenticateToken, async (req: Request, res: Response) => {

    try {

        const id_to_delete = req.params.id

        //check if it is a number
        if (!Number(id_to_delete)) {
            res.status(400).json({ message: "Submission id must be a number" })
            return;
        }

        const delete_results = await connectionPool.query(
            "DELETE FROM submissions WHERE id=$1 RETURNING id", [id_to_delete]
        )
        //check if id exists
        if (delete_results.rows.length === 0) {
            res.status(404).json({ message: "Submission id is not found" })
            return;
        }
        res.status(200).json({ message: "Submission deleted successfully" })
    }
    catch (error) {
        console.log(error)
        res.status(500).json({ message: "Something went wrong" })
    }
})

//Adding comments 
router.post("/:id/comments", authenticateToken, validateFields(["content"]), async (req: Request, res: Response) => {
    try {
        const submission_id = req.params.id
        const comment = req.body.content

        //Only reviewers are allowed to comment
        if ((req as any).user!.role !== "reviewer") {
            res.status(403).json({ message: "Only reviewers are allowed to comment" })
            return;
        }

        //Check if submission with the id exists 
        const submission_res = await connectionPool.query(
            "SELECT id FROM submissions WHERE id=$1", [submission_id]
        )

        //if there's no results then there's no submission with that id 
        if (submission_res.rows.length === 0) {
            res.status(404).json({ message: "Submission with this id doesn't exist" })
            return;
        }

        const commenter_id = (req as any).user!.id

        const writeComment = await connectionPool.query(
            "INSERT INTO comments(submission_id,author_id,content) VALUES($1,$2,$3) RETURNING id,submission_id,author_id,content,created_at", [submission_id, commenter_id, comment]
        )
        sendMessage(`New comment on submission ${submission_id}`)
        //Notify the submitter 
        const submission_owner = await connectionPool.query(
            "SELECT submitted_by FROM submissions WHERE id=$1", [submission_id]
        )
        await connectionPool.query(
            "INSERT INTO notifications(user_id,message) VALUES($1,$2)",
            [submission_owner.rows[0].submitted_by, "A comment has been added to your submission"]
        )
        res.status(201).json({ message: "Comment added successfully", comment: writeComment.rows[0] })
    }
    catch (error) {
        console.log(error)
        res.status(500).json({ message: "Something went wrong" })
    }
})

//List comments for a submission

router.get("/:id/comments", authenticateToken, async (req: Request, res: Response) => {
    try {
        const submission_id = req.params.id

        //check if the submission exists 

        const list_results = await connectionPool.query(
            "SELECT id FROM submissions WHERE id=$1", [submission_id]
        )

        if (list_results.rows.length === 0) {
            res.status(404).json({ message: "There's no submission with this id " })
            return;
        }

        const comments = await connectionPool.query(
            "SELECT id,submission_id,author_id,content FROM comments WHERE submission_id=$1 ", [submission_id]
        )
        res.status(200).json(comments.rows)

    }
    catch (error) {
        console.log(error)
        res.status(500).json({ message: "Something went wrong." })
    }
})

router.post("/:id/approve", authenticateToken, async (req: Request, res: Response) => {

    try {
        const id = req.params.id

        //Ensures it is reviewer who is logged
        if ((req as any).user!.role !== "reviewer") {
            res.status(403).json({ message: "Only reviewer can approve submission" })
            return;
        }

        //check if submission exists with that id 
        const submission_res = await connectionPool.query(
            "SELECT id FROM submissions WHERE id=$1", [id]
        )

        if (submission_res.rows.length === 0) {
            res.status(404).json({ message: "There's no submission with this id " })
            return;
        }
        //Update the submission status 
        const updated_status = await connectionPool.query(
            "UPDATE submissions SET status=$1 WHERE id=$2  RETURNING id,status", ["approved", id]
        )

        //Keep the status change in reviewer history 
        await connectionPool.query(
            "INSERT INTO reviews (submission_id,reviewer_id,action) VALUES($1,$2,$3)", [id, (req as any).user!.id, "approved"]
        )
        //Notify the submitter 
        const submission_owner = await connectionPool.query(
            "SELECT submitted_by FROM submissions WHERE id=$1", [id]
        )
        sendMessage(`Submission is approved `)
        await connectionPool.query(
            "INSERT INTO notifications(user_id,message) VALUES($1,$2)",
            [submission_owner.rows[0].submitted_by, "Your submission was approved."]
        )
        res.status(200).json({ message: "Submission approved successfully", submission: updated_status.rows[0] })
    }
    catch (error) {
        console.log(error)
        res.status(500).json({ message: "Something went wrong " })
    }
})
//Request changes 

router.post("/:id/request-changes", authenticateToken, async (req: Request, res: Response) => {

    try {
        const id = req.params.id

        //Checks if it is the reviewer who is logged in 
        if ((req as any).user!.role !== "reviewer") {
            res.status(403).json({ message: "Only reviewer is allowed to request changes." })
            return;
        }
        const id_results = await connectionPool.query(
            "SELECT id FROM submissions WHERE id=$1", [id]
        )
        //checks if the id exists 
        if (id_results.rows.length === 0) {
            res.status(404).json({ message: "Submission id is not found." })
            return;
        }
        const updated_status = await connectionPool.query(
            "UPDATE submissions SET status=$1 WHERE id=$2 RETURNING id,status", ["changes_requested", id]
        )
        //insert the newl updated status to the table 
        await connectionPool.query(
            "INSERT INTO reviews (submission_id,reviewer_id,action) VALUES($1,$2,$3)", [id, (req as any).user!.id, "changes_requested"]
        )
        //Notify the submitter
        const submission_owner = await connectionPool.query(
            "SELECT submitted_by FROM submissions WHERE id=$1", [id]
        )
        await connectionPool.query(
            "INSERT INTO notifications (user_id,message) VALUES($1,$2)", [submission_owner.rows[0].submitted_by, "Changes were requested on your submission."]
        )
        sendMessage(`Changes are requested on your submission `)
        res.status(200).json({ message: "Changes requested successfully", submission: updated_status.rows[0] })
    }
    catch (error) {
        console.log(error)
        res.status(500).json({ message: "Something went wrong." })
    }
})

//View the history of reviews

router.get("/:id/reviews", authenticateToken, async (req: Request, res: Response) => {
    try {
        const id = req.params.id

        const submission_results = await connectionPool.query(
            "SELECT id FROM submissions WHERE id=$1", [id]
        )
        if (submission_results.rows.length === 0) {
            res.status(404).json({ message: "Submission id is not found" })
            return;
        }
        const reviews = await connectionPool.query(
            "SELECT * FROM reviews WHERE submission_id=$1", [id]
        )
        res.status(200).json(reviews.rows)
    }
    catch (error) {
        console.log(error)
        res.status(500).json({ message: "Something went wrong." })
    }
})




export default router
