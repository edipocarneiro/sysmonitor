.PHONY: dev down backend-test frontend-check agent-check

dev:
	docker compose -f deploy/docker-compose.yml --env-file .env up --build

down:
	docker compose -f deploy/docker-compose.yml --env-file .env down

backend-test:
	cd backend && ./mvnw verify

frontend-check:
	cd frontend && npm ci && npm run typecheck && npm run lint && npm run build

agent-check:
	cd agent && go test ./... && go vet ./...
