TF = infrastructure/terraform
.PHONY: test dashboard up down fmt demo

test:            ## run unit tests
	pytest -q
	cd backend/springboot-api && mvn -B verify

dashboard:       ## build the React dashboard
	cd frontend/react-dashboard && npm ci && npm run build

demo:            ## dashboard in demo mode at http://localhost:5173
	cd frontend/react-dashboard && npm install && npm run dev

up:              ## create the environment
	cd $(TF) && terraform init -backend-config=backend.hcl && terraform apply

down:            ## destroy the environment (run at the end of every session)
	cd $(TF) && terraform destroy

fmt:
	cd $(TF) && terraform fmt -recursive
