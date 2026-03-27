from django.urls import path
from . import views

from django.urls import path
from . import views

urlpatterns = [
    path('detect/', views.detect_view, name='detect'),
    path('', views.home, name='home'),
]