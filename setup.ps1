# setup.ps1 - Build, Deploy and Verify the Kubernetes Node.js App
# Usage: .\setup.ps1           -> Full deploy
#        .\setup.ps1 -Teardown -> Remove everything
#        .\setup.ps1 -Rebuild  -> Force rebuild Docker image

param (
    [switch]$Teardown,
    [switch]$Rebuild
)

$ErrorActionPreference = "Stop"
$IMAGE_NAME   = "kube-node-app"
$IMAGE_TAG    = "latest"
$SERVICE_PORT = 30080
$K8S_DIR      = "$PSScriptRoot\k8s"

function Print-Header {
    param([string]$msg)
    Write-Host ""
    Write-Host "===================================================" -ForegroundColor Cyan
    Write-Host "  [K8S] $msg" -ForegroundColor Cyan
    Write-Host "===================================================" -ForegroundColor Cyan
}

function Print-Step {
    param([string]$msg)
    Write-Host "  --> $msg" -ForegroundColor Yellow
}

function Print-Success {
    param([string]$msg)
    Write-Host "  [OK] $msg" -ForegroundColor Green
}

function Print-Info {
    param([string]$msg)
    Write-Host "  [i]  $msg" -ForegroundColor Blue
}

function Print-Error {
    param([string]$msg)
    Write-Host "  [X]  $msg" -ForegroundColor Red
}

# --------------------------------------------------------------------------
# TEARDOWN
# --------------------------------------------------------------------------
if ($Teardown) {
    Print-Header "Tearing Down Kubernetes Resources"
    Print-Step "Deleting HPA..."
    kubectl delete -f "$K8S_DIR\hpa.yaml"        --ignore-not-found
    Print-Step "Deleting Service..."
    kubectl delete -f "$K8S_DIR\service.yaml"    --ignore-not-found
    Print-Step "Deleting Deployment..."
    kubectl delete -f "$K8S_DIR\deployment.yaml" --ignore-not-found
    Print-Step "Deleting ConfigMap..."
    kubectl delete -f "$K8S_DIR\configmap.yaml"  --ignore-not-found
    Print-Success "All Kubernetes resources removed."
    exit 0
}

# --------------------------------------------------------------------------
# STEP 1: Prerequisites
# --------------------------------------------------------------------------
Print-Header "Step 1: Checking Prerequisites"

$tools = @("docker", "kubectl")
foreach ($tool in $tools) {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        Print-Error "'$tool' not found. Please install it first."
        exit 1
    }
    Print-Success "$tool found"
}

try {
    kubectl cluster-info 2>&1 | Out-Null
    Print-Success "Kubernetes cluster is reachable"
}
catch {
    Print-Error "Kubernetes is not running."
    Write-Host "    -> Enable Kubernetes in Docker Desktop: Settings > Kubernetes > Enable Kubernetes" -ForegroundColor Gray
    exit 1
}

# --------------------------------------------------------------------------
# STEP 2: Build Docker image
# --------------------------------------------------------------------------
Print-Header "Step 2: Building Docker Image"

$imageExists = docker images -q "${IMAGE_NAME}:${IMAGE_TAG}" 2>$null
if ($Rebuild -or (-not $imageExists)) {
    Print-Step "Building ${IMAGE_NAME}:${IMAGE_TAG} ..."
    docker build -t "${IMAGE_NAME}:${IMAGE_TAG}" "$PSScriptRoot"
    Print-Success "Docker image built successfully"
}
else {
    Print-Info "Image '${IMAGE_NAME}:${IMAGE_TAG}' already exists. Use -Rebuild to force a new build."
}

# --------------------------------------------------------------------------
# STEP 3: Apply ConfigMap
# --------------------------------------------------------------------------
Print-Header "Step 3: Applying ConfigMap"
Print-Step "kubectl apply -f configmap.yaml"
kubectl apply -f "$K8S_DIR\configmap.yaml"
Print-Success "ConfigMap applied"

# --------------------------------------------------------------------------
# STEP 4: Apply Deployment
# --------------------------------------------------------------------------
Print-Header "Step 4: Applying Deployment (3 replicas)"
Print-Step "kubectl apply -f deployment.yaml"
kubectl apply -f "$K8S_DIR\deployment.yaml"
Print-Success "Deployment applied"

# --------------------------------------------------------------------------
# STEP 5: Apply Service
# --------------------------------------------------------------------------
Print-Header "Step 5: Applying Service (NodePort)"
Print-Step "kubectl apply -f service.yaml"
kubectl apply -f "$K8S_DIR\service.yaml"
Print-Success "Service applied"

# --------------------------------------------------------------------------
# STEP 6: Apply HPA
# --------------------------------------------------------------------------
Print-Header "Step 6: Applying Horizontal Pod Autoscaler"
Print-Step "kubectl apply -f hpa.yaml"
kubectl apply -f "$K8S_DIR\hpa.yaml"
Print-Success "HPA applied"

# --------------------------------------------------------------------------
# STEP 7: Wait for pods
# --------------------------------------------------------------------------
Print-Header "Step 7: Waiting for Pods to be Ready (up to 60s)"
Print-Step "kubectl rollout status ..."
kubectl rollout status deployment/kube-node-app --timeout=60s
Print-Success "All pods are running!"

# --------------------------------------------------------------------------
# STEP 8: Status summary
# --------------------------------------------------------------------------
Print-Header "Deployment Status"

Write-Host ""
Write-Host "  PODS:" -ForegroundColor White
kubectl get pods -l app=kube-node-app -o wide

Write-Host ""
Write-Host "  SERVICE:" -ForegroundColor White
kubectl get service kube-node-service

Write-Host ""
Write-Host "  HPA:" -ForegroundColor White
kubectl get hpa kube-node-hpa

# --------------------------------------------------------------------------
# STEP 9: Print access info
# --------------------------------------------------------------------------
Print-Header "All Done! Application is Ready"

Write-Host ""
Write-Host "  Access URLs:" -ForegroundColor White
Write-Host ("    Main:       http://localhost:" + $SERVICE_PORT + "/")          -ForegroundColor Cyan
Write-Host ("    Stats:      http://localhost:" + $SERVICE_PORT + "/stats")     -ForegroundColor Cyan
Write-Host ("    Dashboard:  http://localhost:" + $SERVICE_PORT + "/dashboard") -ForegroundColor Cyan
Write-Host ("    Health:     http://localhost:" + $SERVICE_PORT + "/health")    -ForegroundColor Cyan
Write-Host ""
Write-Host "  Load balancing test (run multiple times - watch pod name rotate):" -ForegroundColor White
Write-Host '    1..10 | ForEach-Object { (Invoke-RestMethod http://localhost:30080/).pod.name }' -ForegroundColor Gray
Write-Host ""
Write-Host "  Auto-healing test:" -ForegroundColor White
Write-Host '    kubectl delete pod <any-pod-name>' -ForegroundColor Gray
Write-Host '    kubectl get pods -w      # Watch K8s restart it automatically' -ForegroundColor Gray
Write-Host ""
Write-Host "  Teardown:" -ForegroundColor White
Write-Host '    .\setup.ps1 -Teardown' -ForegroundColor Gray
Write-Host ""

# --------------------------------------------------------------------------
# Optional: Open browser
# --------------------------------------------------------------------------
$open = Read-Host "  Open dashboard in browser now? (y/n)"
if ($open -eq 'y' -or $open -eq 'Y') {
    Start-Process ("http://localhost:" + $SERVICE_PORT + "/dashboard")
}
